"""In-memory SQL sandbox for the What-If simulation.

WHY IN MEMORY, REBUILT EVERY TIME
A replay is the student's schema script, then the baseline records, then every
scenario's records, run in that order. That is milliseconds of work, so each
replay builds a fresh ``:memory:`` database instead of keeping a file per
student: nothing to clean up, nothing shared between students, no Windows file
locks (see utils/lab_cleanup.py for what files cost the Labs feature), and the
same input always produces the same result.

WHY ROWS, NOT SQL, FOR RECORDS
Scenario records arrive from the mapper as ``{table, values}`` rows and are
rendered here as parameterised INSERTs. The LLM never writes SQL text, so a
record's free text ("O'Brien", a course titled "Pragmatic Design") can neither
break quoting nor smuggle a statement in, and the exact values of a rejected
row are known, which is what lets the caller find the row it collided with.

SAFETY
Student SQL is untrusted, and it runs with DDL and DML allowed. Three layers:
  * a keyword scan for ATTACH / DETACH / PRAGMA / VACUUM that ignores string
    literals, quoted identifiers and comments. advanced_sql_grader's
    is_permissive_but_safe scans raw substrings, which would refuse a schema
    whose CHECK constraint lists a course called "Pragmatic Design";
  * a SQLite authorizer that denies ATTACH, DETACH and PRAGMA, installed only
    while untrusted SQL runs. Akela's own pragmas (foreign_keys, table_info,
    foreign_key_check) run with it removed;
  * limits: script size, statement count, value length, and one time budget for
    the whole sandbox (core/query_deadline.attach_deadline).
"""

import re
import sqlite3
from dataclasses import asdict, dataclass
from typing import Optional

from app.core.query_deadline import attach_deadline
from app.core.sql_dialect import to_sqlite

MAX_SCRIPT_CHARS = 100_000
MAX_STATEMENTS = 300
# One value (a TEXT or BLOB) may not exceed this. Without it a single
# zeroblob(1e9) or a recursive string doubling exhausts server memory long
# before the time budget runs out.
MAX_VALUE_BYTES = 1_000_000
TIMEOUT_SECONDS = 8
SAMPLE_ROWS = 50

TIMEOUT_MESSAGE = "Time limit reached"

# String literals, quoted identifiers and comments: blanked out before the
# keyword scan, so only SQL the database would actually execute is searched.
_LITERAL_OR_COMMENT = re.compile(
    r"'(?:[^']|'')*'"
    r'|"(?:[^"]|"")*"'
    r"|`(?:[^`]|``)*`"
    r"|\[[^\]]*\]"
    r"|--[^\n]*"
    r"|/\*.*?(?:\*/|$)",
    re.S,
)
_COMMENT = re.compile(r"--[^\n]*|/\*.*?(?:\*/|$)", re.S)
_BLOCKED = re.compile(r"\b(ATTACH|DETACH|PRAGMA|VACUUM)\b", re.I)

_DENIED_ACTIONS = {sqlite3.SQLITE_ATTACH, sqlite3.SQLITE_DETACH, sqlite3.SQLITE_PRAGMA}
# Readbacks only read. Everything else, including temp tables, is refused.
_READ_ACTIONS = {sqlite3.SQLITE_SELECT, sqlite3.SQLITE_READ, sqlite3.SQLITE_FUNCTION,
                 getattr(sqlite3, "SQLITE_RECURSIVE", sqlite3.SQLITE_SELECT)}
# Pragmas that only describe a table, as a query reads them
# (SELECT * FROM pragma_table_info('T')): what a student asks to see a
# table's columns, keys or indexes. Read-only; every other pragma stays denied,
# and a PRAGMA statement is still refused by the keyword scan.
_DESCRIBE_PRAGMAS = {"table_info", "table_xinfo", "index_list", "index_info", "index_xinfo",
                     "foreign_key_list"}


_CONTRADICTS = object()   # _merge_fill: the row disagrees with the one under its key


class SandboxError(Exception):
    """The input is refused before anything runs (too large, too many statements)."""


@dataclass
class StatementResult:
    index: int
    sql: str
    ok: bool
    error: Optional[str] = None
    # The SQLite rewrite that ran in place of a MySQL-flavoured original.
    ran_as: Optional[str] = None
    # Not run: an earlier statement failed and the script stops on error.
    skipped: bool = False


@dataclass
class RecordResult:
    record_id: str
    stored: bool
    error: Optional[str] = None
    # The row that was rejected, so the caller can name its table and values.
    failed_row: Optional[dict] = None


def blocked_keyword(sql: str) -> Optional[str]:
    """The first refused keyword that would actually execute, or None."""
    m = _BLOCKED.search(_LITERAL_OR_COMMENT.sub(" ", sql or ""))
    return m.group(1).upper() if m else None


def _has_code(stmt: str) -> bool:
    return bool(_COMMENT.sub("", stmt).strip(" \t\r\n;"))


def split_statements(sql: str) -> list:
    """Split a script into statements the way SQLite reads it.

    Splitting on every ';' would cut a string literal containing one, or a
    trigger body (BEGIN ... ; ... END;). Instead the pieces between semicolons
    are accumulated until sqlite3.complete_statement says the buffer is one
    whole statement.
    """
    out, buf = [], ""
    for part in (sql or "").split(";"):
        buf += part + ";"
        if sqlite3.complete_statement(buf):
            if _has_code(buf):
                out.append(buf.strip())
            buf = ""
    # The loop added one ';' the source did not have; an unfinished statement
    # is kept so SQLite reports its own error for it.
    rest = buf[:-1]
    if _has_code(rest):
        out.append(rest.strip())
    return out


def quote_ident(name: str) -> str:
    return '"' + str(name).replace('"', '""') + '"'


def _message(exc: Exception) -> str:
    text = str(exc)
    return TIMEOUT_MESSAGE if text == "interrupted" else text


def _deny_escape(action, *_):
    return sqlite3.SQLITE_DENY if action in _DENIED_ACTIONS else sqlite3.SQLITE_OK


def _read_only(action, arg1=None, *_):
    if action == sqlite3.SQLITE_PRAGMA:
        return sqlite3.SQLITE_OK if str(arg1 or "").lower() in _DESCRIBE_PRAGMAS else sqlite3.SQLITE_DENY
    return sqlite3.SQLITE_OK if action in _READ_ACTIONS else sqlite3.SQLITE_DENY


class Sandbox:
    """One throwaway database. Use as a context manager."""

    def __init__(self, timeout_seconds: float = TIMEOUT_SECONDS):
        # isolation_level=None: autocommit, so transactions are exactly the
        # SAVEPOINTs below and whatever the student's own script opens.
        self.conn = sqlite3.connect(":memory:", isolation_level=None, check_same_thread=False)
        self.conn.execute("PRAGMA foreign_keys = ON")
        if hasattr(self.conn, "setlimit"):
            self.conn.setlimit(sqlite3.SQLITE_LIMIT_LENGTH, MAX_VALUE_BYTES)
        attach_deadline(self.conn, timeout_seconds, grace_seconds=0)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    def close(self):
        try:
            self.conn.close()
        except sqlite3.Error:
            pass

    # ---- untrusted SQL -------------------------------------------------

    def _run_guarded(self, sql: str, params=(), authorizer=_deny_escape):
        self.conn.set_authorizer(authorizer)
        try:
            cur = self.conn.execute(sql, params)
            return cur.fetchall() if cur.description else [], cur.description
        finally:
            self.conn.set_authorizer(None)

    def run_script(self, sql: str, *, stop_on_error: bool = False) -> list:
        """Run a student script statement by statement.

        A schema build continues past an error, so the student sees every
        broken statement at once, as a console would. A migration stops at the
        first one (stop_on_error), as a migration tool would: running the later
        statements of a half-applied migration only produces misleading errors.
        """
        if len(sql or "") > MAX_SCRIPT_CHARS:
            raise SandboxError(f"The script is longer than {MAX_SCRIPT_CHARS} characters.")
        statements = split_statements(sql)
        if len(statements) > MAX_STATEMENTS:
            raise SandboxError(f"The script has more than {MAX_STATEMENTS} statements.")

        results, failed = [], False
        for i, stmt in enumerate(statements):
            if failed and stop_on_error:
                results.append(StatementResult(i, stmt, ok=False, skipped=True))
                continue
            result = self._run_statement(i, stmt)
            failed = failed or not result.ok
            results.append(result)
        return results

    def _run_statement(self, index: int, stmt: str) -> StatementResult:
        word = blocked_keyword(stmt)
        if word:
            return StatementResult(index, stmt, ok=False, error=f"{word} is not allowed here.")
        try:
            self._run_guarded(stmt)
            return StatementResult(index, stmt, ok=True)
        except sqlite3.OperationalError as exc:
            original = _message(exc)
            if original == TIMEOUT_MESSAGE:
                return StatementResult(index, stmt, ok=False, error=original)
            # The course writes MySQL; SQLite lacks some of it (AUTO_INCREMENT,
            # backticks, DATEDIFF). A rewrite is tried only after the original
            # failed, so a working statement is never altered.
            rewritten = to_sqlite(stmt)
            if rewritten and not blocked_keyword(rewritten):
                try:
                    self._run_guarded(rewritten)
                    return StatementResult(index, stmt, ok=True, ran_as=rewritten)
                except sqlite3.Error:
                    pass
            return StatementResult(index, stmt, ok=False, error=original)
        except sqlite3.Error as exc:
            return StatementResult(index, stmt, ok=False, error=_message(exc))

    # ---- records --------------------------------------------------------

    def insert_record(self, record_id: str, rows: list, *, foreign_keys: bool = True) -> RecordResult:
        """Insert one record's rows atomically: all of them or none.

        foreign_keys=False is only for a dirty-data orphan, which stands for
        rows imported before foreign keys existed. The pragma is a no-op inside
        a transaction, so any open one is committed first.
        """
        if not rows:
            return RecordResult(record_id, stored=False)
        if not foreign_keys:
            if self.conn.in_transaction:
                self.conn.execute("COMMIT")
            self.conn.execute("PRAGMA foreign_keys = OFF")
        try:
            self.conn.execute("SAVEPOINT whatif_record")
            for row in rows:
                try:
                    fill = self._merge_fill(row)
                    if fill is _CONTRADICTS:
                        # Reported as the clash it is, in SQLite's own words, even
                        # where the row would also have failed another constraint
                        # first (a NOT NULL it leaves out): the key is the finding.
                        cols = ", ".join(f"{row['table']}.{c}" for c in self._primary_key(row["table"]))
                        raise sqlite3.IntegrityError(f"UNIQUE constraint failed: {cols}")
                    if fill is None:
                        sql, params = render_insert(row)
                        self._run_guarded(sql, params)
                    elif fill:
                        sql, params = self._render_fill(row, fill)
                        self._run_guarded(sql, params)
                except (sqlite3.Error, ValueError) as exc:
                    self._rollback_record()
                    return RecordResult(record_id, stored=False, error=_message(exc), failed_row=row)
            self.conn.execute("RELEASE whatif_record")
            return RecordResult(record_id, stored=True)
        finally:
            if not foreign_keys:
                self.conn.execute("PRAGMA foreign_keys = ON")

    def _merge_fill(self, row: dict) -> Optional[dict]:
        """A later fact about something already stored is not a second row.

        Measured on question 37: "Lucas signs with Berlin FC" came after "Lucas is
        a midfielder from Germany", the design keeps the team on the PLAYER row
        (correct for "signed with a single team"), and inserting Lucas again
        clashed with his own key, as if the design were wrong. So when a row's
        primary key is already in its table:

          returns {col: value}  the blanks there it fills: UPDATE them
          returns {}            it adds nothing: the fact is already stored
          returns None          no such row: INSERT
          returns _CONTRADICTS  it contradicts a value there (grade A there, B
                                here): a real key clash, reported as one

        Only blanks are ever filled, so a real collision is never hidden.
        """
        table, values = row.get("table"), row.get("values") or {}
        if not table or not values:
            return None
        try:
            pk = self._primary_key(table)
        except sqlite3.Error:
            return None
        given = {k.lower(): (k, v) for k, v in values.items()}
        if not pk or any(c.lower() not in given or given[c.lower()][1] is None for c in pk):
            return None
        existing = self.find_row(table, {c: given[c.lower()][1] for c in pk})
        if existing is None:
            return None
        have = {k.lower(): v for k, v in existing.items()}
        fill = {}
        for low, (col, v) in given.items():
            if v is None or low not in have:
                continue
            if have[low] is None:
                fill[col] = v
            elif have[low] != v and str(have[low]) != str(v):
                return _CONTRADICTS
        return fill

    def _render_fill(self, row: dict, fill: dict) -> tuple:
        table = row["table"]
        values = row["values"]
        pk = self._primary_key(table)
        by_low = {k.lower(): v for k, v in values.items()}
        sets = ", ".join(f"{quote_ident(c)} = ?" for c in fill)
        where = " AND ".join(f"{quote_ident(c)} IS ?" for c in pk)
        return (f"UPDATE {quote_ident(table)} SET {sets} WHERE {where}",
                tuple(fill.values()) + tuple(by_low[c.lower()] for c in pk))

    def _rollback_record(self):
        try:
            self.conn.execute("ROLLBACK TO whatif_record")
            self.conn.execute("RELEASE whatif_record")
        except sqlite3.Error:
            pass

    # ---- reads ----------------------------------------------------------

    def query(self, sql: str, params=()) -> tuple:
        """Run a read-only SELECT (readbacks). Returns (columns, rows)."""
        if blocked_keyword(sql):
            raise sqlite3.DatabaseError("not allowed")
        rows, description = self._run_guarded(sql, params, authorizer=_read_only)
        return [d[0] for d in description or []], rows

    def find_row(self, table: str, match: dict) -> Optional[dict]:
        """The existing row equal to ``match`` on every given column, if any."""
        if not match:
            return None
        where = " AND ".join(f"{quote_ident(c)} IS ?" for c in match)
        try:
            columns, rows = self.query(
                f"SELECT * FROM {quote_ident(table)} WHERE {where} LIMIT 1", tuple(match.values()))
        except sqlite3.Error:
            return None
        return dict(zip(columns, rows[0])) if rows else None

    def rows(self, table: str, limit: int = SAMPLE_ROWS) -> dict:
        columns, rows = self.query(f"SELECT * FROM {quote_ident(table)} LIMIT ?", (int(limit),))
        return {"columns": columns, "rows": [dict(zip(columns, r)) for r in rows]}

    def foreign_key_violations(self) -> list:
        return [{"table": t, "rowid": rowid, "parent": parent}
                for t, rowid, parent, _ in self.conn.execute("PRAGMA foreign_key_check").fetchall()]

    def introspect(self, sample_rows: int = SAMPLE_ROWS) -> dict:
        """The schema plus sample rows, in the DatabaseState shape that
        DatabaseStateView renders, with keys, foreign keys and unique
        constraints added (lab_db_manager.get_schema_info has none of those)."""
        c = self.conn
        tables = []
        for name, create_sql in c.execute(
                "SELECT name, sql FROM sqlite_master WHERE type = 'table' "
                "AND name NOT LIKE 'sqlite_%' ORDER BY name").fetchall():
            cols = c.execute("SELECT name, type, \"notnull\", dflt_value, pk "
                             "FROM pragma_table_info(?) ORDER BY cid", (name,)).fetchall()
            columns = [{"name": n, "type": t or "", "notnull": bool(nn), "default_value": d,
                        "pk": bool(pk), "pk_position": pk} for n, t, nn, d, pk in cols]
            primary_key = [col["name"] for col in sorted(
                (col for col in columns if col["pk"]), key=lambda col: col["pk_position"])]
            tables.append({
                "name": name,
                "create_sql": create_sql,
                "columns": columns,
                "primary_key": primary_key,
                "foreign_keys": self._foreign_keys(name),
                "unique": self._unique_sets(name),
                "row_count": c.execute(f"SELECT COUNT(*) FROM {quote_ident(name)}").fetchone()[0],
                "sample_data": self.rows(name, sample_rows),
            })
        return {"tables": tables}

    def _primary_key(self, table: str) -> list:
        return [n for n, _ in self.conn.execute(
            "SELECT name, pk FROM pragma_table_info(?) WHERE pk > 0 ORDER BY pk", (table,)).fetchall()]

    def _foreign_keys(self, table: str) -> list:
        groups: dict = {}
        for fid, _seq, ref, frm, to, on_update, on_delete, _match in self.conn.execute(
                "SELECT * FROM pragma_foreign_key_list(?) ORDER BY id, seq", (table,)).fetchall():
            g = groups.setdefault(fid, {"columns": [], "ref_table": ref, "ref_columns": [],
                                        "on_update": on_update, "on_delete": on_delete})
            g["columns"].append(frm)
            g["ref_columns"].append(to)
        for g in groups.values():
            # "REFERENCES Course" without a column list means the parent's key.
            if any(col is None for col in g["ref_columns"]):
                g["ref_columns"] = self._primary_key(g["ref_table"])
        return list(groups.values())

    def _unique_sets(self, table: str) -> list:
        """Column sets declared UNIQUE (constraint or unique index), excluding the PK."""
        out = []
        for _seq, index, unique, origin, partial in self.conn.execute(
                "SELECT * FROM pragma_index_list(?)", (table,)).fetchall():
            if not unique or origin == "pk" or partial:
                continue
            cols = [n for _, _, n in self.conn.execute(
                "SELECT seqno, cid, name FROM pragma_index_info(?) ORDER BY seqno", (index,)).fetchall()]
            if cols and all(cols):          # an expression index has no column names
                out.append(cols)
        return out


def render_insert(row: dict) -> tuple:
    """``{table, values}`` -> a parameterised INSERT. Raises ValueError on a malformed row."""
    table = row.get("table") if isinstance(row, dict) else None
    values = row.get("values") if isinstance(row, dict) else None
    if not table or not isinstance(values, dict) or not values:
        raise ValueError("malformed row: needs a table and at least one value")
    cols = ", ".join(quote_ident(k) for k in values)
    marks = ", ".join("?" for _ in values)
    return f"INSERT INTO {quote_ident(table)} ({cols}) VALUES ({marks})", tuple(values.values())


def results_as_dicts(results: list) -> list:
    return [asdict(r) for r in results]


def build(schema_sql: str, batches: Optional[list] = None, *, sample_rows: int = SAMPLE_ROWS) -> dict:
    """Schema script, then record batches, then the resulting state.

    ``batches`` is a list of ``{"record_id", "rows", "foreign_keys"?}``.
    """
    with Sandbox() as sb:
        statements = sb.run_script(schema_sql)
        records = [sb.insert_record(b["record_id"], b.get("rows") or [],
                                    foreign_keys=b.get("foreign_keys", True))
                   for b in batches or []]
        return {
            "statements": results_as_dicts(statements),
            "records": results_as_dicts(records),
            "state": sb.introspect(sample_rows),
        }


def schema_ok(statements: list) -> bool:
    return all(s.get("ok") if isinstance(s, dict) else s.ok for s in statements)

