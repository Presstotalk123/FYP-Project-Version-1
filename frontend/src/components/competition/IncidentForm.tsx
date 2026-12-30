'use client';

import { useState } from 'react';
import { Tabs } from '@mantine/core';
import { IconBulb, IconCode, IconDatabase, IconFileText, IconPlus, IconTrash } from '@tabler/icons-react';
import type { Cell, IncidentDocument, QueryOutput } from '@/types/competition.types';
import styles from './IncidentForm.module.css';

export type IncidentSection = 'overview' | 'queries' | 'datasets' | 'hints';
type Component = IncidentDocument['components'][number];
type Scenario = IncidentDocument['scenarios'][number];
type Output = Pick<QueryOutput, 'columns' | 'rows'>;

const faultTemplates = [
  ['manual:v1', 'Manually authored fault'],
  ['left_to_inner:v1', 'INNER JOIN removes unmatched records'],
  ['remove_distinct:v1', 'Missing DISTINCT introduces duplicates'],
  ['invert_exists:v1', 'EXISTS / NOT EXISTS is reversed'],
  ['count_all:v1', 'COUNT(*) counts unmatched rows'],
  ['wrong_join_key:v1', 'JOIN uses the wrong key'],
  ['reverse_comparison:v1', 'Comparison operator is reversed'],
  ['left_join_where:v1', 'WHERE filters out unmatched LEFT JOIN rows'],
];

function nextId(prefix: string, ids: string[]) {
  let number = 1;
  while (ids.includes(`${prefix}_${number}`)) number++;
  return `${prefix}_${number}`;
}

function RemoveButton({ label, disabled, onClick }: { label: string; disabled?: boolean; onClick: () => void }) {
  return <button type="button" className={styles.removeButton} aria-label={label} title={label} disabled={disabled} onClick={onClick}><IconTrash size={16} aria-hidden="true" /></button>;
}

function NumberCell({ value, label, min, max, onChange }: { value: number; label: string; min?: number; max?: number; onChange: (value: number) => void }) {
  // Keep incomplete numbers in the input while the document retains the last
  // valid number. Native form validation blocks saving an empty numeric cell.
  const [draft, setDraft] = useState({ value, text: String(value) });
  return <input aria-label={label} type="number" min={min} max={max} step="any" required value={draft.value === value ? draft.text : String(value)} onChange={event => {
    const text = event.target.value;
    const valid = text !== '' && Number.isFinite(event.target.valueAsNumber);
    const number = valid ? event.target.valueAsNumber : value;
    setDraft({ value: number, text });
    if (valid) onChange(number);
  }} />;
}

function ResultCell({ value, label, onChange }: { value: Cell; label: string; onChange: (value: Cell) => void }) {
  const type = value === null ? 'null' : typeof value;
  return <div className={styles.resultCell}>
    <select aria-label={`${label} type`} value={type} onChange={event => {
      const next = event.target.value;
      onChange(next === 'null' ? null : next === 'number' ? 0 : next === 'boolean' ? false : value === null ? '' : String(value));
    }}><option value="string">Text</option><option value="number">Number</option><option value="boolean">Boolean</option><option value="null">NULL</option></select>
    {type === 'null' ? <span className={styles.nullValue}>NULL · no value</span> : typeof value === 'number' ? <NumberCell value={value} label={`${label} value`} onChange={onChange} /> : typeof value === 'boolean' ? <select aria-label={`${label} value`} value={String(value)} onChange={event => onChange(event.target.value === 'true')}><option value="true">True</option><option value="false">False</option></select> : <input aria-label={`${label} value`} value={String(value)} onChange={event => onChange(event.target.value)} />}
  </div>;
}

function ExpectedOutput({ value, label, onChange }: { value: Output; label: string; onChange: (output: Output) => void }) {
  const [page, setPage] = useState(0);
  const [rowKeys, setRowKeys] = useState(() => value.rows.map((_, index) => `row_${index}`));
  const [columnKeys, setColumnKeys] = useState(() => value.columns.map((_, index) => `column_${index}`));
  const pageSize = 20;
  const lastPage = Math.max(0, Math.ceil(value.rows.length / pageSize) - 1);
  const currentPage = Math.min(page, lastPage);
  const start = currentPage * pageSize;
  function changeCell(rowIndex: number, columnIndex: number, cell: Cell) {
    onChange({ ...value, rows: value.rows.map((row, index) => index === rowIndex ? row.map((old, column) => column === columnIndex ? cell : old) : row) });
  }
  function addColumn() {
    setColumnKeys(keys => [...keys, crypto.randomUUID()]);
    onChange({ columns: [...value.columns, nextId('column', value.columns)], rows: value.rows.map(row => [...row, null]) });
  }
  function removeColumn(columnIndex: number) {
    setColumnKeys(keys => keys.filter((_, index) => index !== columnIndex));
    onChange({ columns: value.columns.filter((_, index) => index !== columnIndex), rows: value.rows.map(row => row.filter((_, index) => index !== columnIndex)) });
  }
  function addRow() {
    setRowKeys(keys => [...keys, crypto.randomUUID()]);
    onChange({ ...value, rows: [...value.rows, value.columns.map(() => null)] });
    setPage(Math.floor(value.rows.length / pageSize));
  }
  function removeRow(rowIndex: number) {
    setRowKeys(keys => keys.filter((_, index) => index !== rowIndex));
    onChange({ ...value, rows: value.rows.filter((_, index) => index !== rowIndex) });
  }
  return <section className={styles.outputEditor} aria-label={`${label} expected output`}>
    <div className={styles.sectionHeader}><div><h4>{label}</h4><p>{value.columns.length} columns · {value.rows.length} expected rows</p></div><button type="button" className="btn btn-secondary" disabled={value.columns.length >= 30} onClick={addColumn}><IconPlus size={15} aria-hidden="true" />Add column</button></div>
    {value.columns.length ? <div className={styles.resultTableWrap}><table className={styles.resultTable}>
      <caption className={styles.srOnly}>{label} expected result. Choose each cell’s data type before entering its value.</caption>
      <thead><tr><th scope="col">Row</th>{value.columns.map((column, columnIndex) => <th scope="col" key={columnKeys[columnIndex]}><div className={styles.columnHeader}><input aria-label={`Column ${columnIndex + 1} name`} value={column} onChange={event => onChange({ ...value, columns: value.columns.map((old, index) => index === columnIndex ? event.target.value : old) })} /><RemoveButton label={`Remove column ${columnIndex + 1}`} onClick={() => removeColumn(columnIndex)} /></div></th>)}<th scope="col"><span className={styles.srOnly}>Remove row</span></th></tr></thead>
      <tbody>{value.rows.slice(start, start + pageSize).map((row, index) => {
        const rowIndex = start + index;
        return <tr key={rowKeys[rowIndex]}><th scope="row">{rowIndex + 1}</th>{value.columns.map((column, columnIndex) => <td key={columnKeys[columnIndex]}><ResultCell value={row[columnIndex] ?? null} label={`Row ${rowIndex + 1}, ${column || `column ${columnIndex + 1}`}`} onChange={cell => changeCell(rowIndex, columnIndex, cell)} /></td>)}<td><RemoveButton label={`Remove row ${rowIndex + 1}`} onClick={() => removeRow(rowIndex)} /></td></tr>;
      })}</tbody>
    </table></div> : <p className={styles.emptyState}>Add columns to describe the expected query result.</p>}
    {value.columns.length > 0 && <p className={styles.scrollHelp}>Scroll across the table to edit all columns.</p>}
    {value.columns.length > 0 && value.rows.length === 0 && <p className={styles.emptyState}>No rows expected. Leave this empty for a query that should return no records, or add a row.</p>}
    <div className={styles.outputFooter}><button type="button" className="btn btn-secondary" disabled={!value.columns.length || value.rows.length >= 2000} onClick={addRow}><IconPlus size={15} aria-hidden="true" />Add row</button>{lastPage > 0 && <div className={styles.pagination}><button type="button" className="btn btn-secondary" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous rows</button><span>Page {currentPage + 1} of {lastPage + 1}</span><button type="button" className="btn btn-secondary" disabled={currentPage === lastPage} onClick={() => setPage(currentPage + 1)}>Next rows</button></div>}</div>
  </section>;
}

export function IncidentForm({ value, onChange, section, onSectionChange, onGenerateFault }: { value: IncidentDocument; onChange: (value: IncidentDocument) => void; section: IncidentSection; onSectionChange: (section: IncidentSection) => void; onGenerateFault: (template: string) => Promise<boolean> }) {
  const [faultChoice, setFaultChoice] = useState('manual');
  const [selectedDataset, setSelectedDataset] = useState(value.scenarios.find(item => item.visible)?.id ?? value.scenarios[0]?.id ?? '');
  const scenario = value.scenarios.find(item => item.id === selectedDataset) ?? value.scenarios[0];
  const update = (patch: Partial<IncidentDocument>) => onChange({ ...value, ...patch });
  function changeComponent(id: string, patch: Partial<Component>) {
    update({ components: value.components.map(item => item.id === id ? { ...item, ...patch } : item) });
  }
  function changeScenario(id: string, patch: Partial<Scenario>) {
    update({ scenarios: value.scenarios.map(item => item.id === id ? { ...item, ...patch } : item) });
  }
  function addComponent() {
    const id = nextId('query', value.components.map(item => item.id));
    update({ components: [...value.components, { id, label: 'New query', purpose: '', query: '', reference_query: '', order_sensitive: false, numeric_tolerance: 0 }], scenarios: value.scenarios.map(item => ({ ...item, approved_outputs: { ...item.approved_outputs, [id]: { columns: [], rows: [] } } })) });
  }
  function removeComponent(id: string) {
    const components = value.components.filter(item => item.id !== id);
    update({ components, culprit_component: value.culprit_component === id ? components[0].id : value.culprit_component, scenarios: value.scenarios.map(item => ({ ...item, approved_outputs: Object.fromEntries(Object.entries(item.approved_outputs).filter(([key]) => key !== id)) })) });
  }
  function addScenario() {
    const id = nextId('dataset', value.scenarios.map(item => item.id));
    update({ scenarios: [...value.scenarios, { id, label: 'New test dataset', visible: false, seed_sql: '', approved_outputs: Object.fromEntries(value.components.map(item => [item.id, { columns: [], rows: [] }])) }] });
    setSelectedDataset(id);
  }
  function removeScenario(id: string) {
    const scenarios = value.scenarios.filter(item => item.id !== id);
    if (!scenarios.some(item => item.visible)) scenarios[0] = { ...scenarios[0], visible: true };
    update({ scenarios });
    setSelectedDataset(scenarios[0].id);
  }
  return <Tabs value={section} onChange={next => { if (next) onSectionChange(next as IncidentSection); }} classNames={{ list: styles.tabs, tab: styles.tab }}>
    <Tabs.List aria-label="Incident editing sections">
      <Tabs.Tab value="overview" leftSection={<IconFileText size={17} aria-hidden="true" />}>Overview</Tabs.Tab>
      <Tabs.Tab value="queries" leftSection={<IconCode size={17} aria-hidden="true" />}>SQL & fault</Tabs.Tab>
      <Tabs.Tab value="datasets" leftSection={<IconDatabase size={17} aria-hidden="true" />}>Test datasets</Tabs.Tab>
      <Tabs.Tab value="hints" leftSection={<IconBulb size={17} aria-hidden="true" />}>Hints</Tabs.Tab>
    </Tabs.List>

    <Tabs.Panel value="overview" data-incident-section="overview">
      <section className={styles.section}><div className={styles.sectionHeader}><div><h2>Describe the incident</h2><p>Set the context students will see when they open this mission.</p></div></div>
        <label className={styles.field}>Incident title<input required minLength={3} maxLength={255} value={value.title} onChange={event => update({ title: event.target.value })} /></label>
        <div className={styles.fieldGrid}><label className={styles.field}>Topic<input required minLength={2} maxLength={100} value={value.topic} onChange={event => update({ topic: event.target.value })} /></label><label className={styles.field}>Difficulty<select value={value.difficulty} onChange={event => update({ difficulty: event.target.value as IncidentDocument['difficulty'] })}><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select></label></div>
        <label className={styles.field}>Student response format<select aria-label="Student response format" value={value.report_style ?? 'investigation'} onChange={event => update({ report_style: event.target.value as IncidentDocument['report_style'] })}><option value="investigation">Investigation report — evidence, diagnosis and repair</option><option value="verdict" disabled={value.components.length !== 1}>Single-query verdict — correct / incorrect and explanation</option></select><span>Single-query verdicts require exactly one query. Investigation reports support up to four.</span></label>
        <label className={styles.field}>Application complaint<textarea aria-label="Application complaint" required minLength={15} maxLength={3000} value={value.complaint} onChange={event => update({ complaint: event.target.value })} /><span>Describe what users observe going wrong.</span></label>
        <label className={styles.field}>Required application behaviour<textarea aria-label="Required application behaviour" required minLength={15} maxLength={5000} value={value.business_rules} onChange={event => update({ business_rules: event.target.value })} /><span>Explain the records, duplicates, ordering and missing values the result should contain.</span></label>
      </section>
    </Tabs.Panel>

    <Tabs.Panel value="queries" data-incident-section="queries">
      <div className={styles.sectionStack}>
        <section className={styles.section}><h2>Database structure</h2><p>Define the tables used by every test dataset. Add the records separately under Test datasets.</p><label className={styles.field}>Database schema SQL<textarea className={styles.sqlInput} spellCheck={false} required minLength={10} maxLength={100000} value={value.schema_sql} onChange={event => update({ schema_sql: event.target.value })} /></label></section>
        <section className={styles.section}>
          <h2>Create the fault</h2>
          <div className={styles.fieldGrid}>
            <label className={styles.field}>Faulty application query<select value={value.culprit_component} onChange={event => { update({ culprit_component: event.target.value }); setFaultChoice('manual'); }}>{value.components.map(component => <option key={component.id} value={component.id}>{component.label}</option>)}</select></label>
            <label className={styles.field}>Fault to introduce<select value={faultChoice} onChange={event => {
              const choice = event.target.value;
              if (choice === 'manual') setFaultChoice(choice);
              else void onGenerateFault(choice).then(applied => { if (applied) setFaultChoice(choice); });
            }}><option value="manual">Manually Create Fault</option><option value="left_to_inner">LEFT JOIN → INNER JOIN</option><option value="remove_distinct">Remove required DISTINCT</option><option value="invert_exists">Invert EXISTS / NOT EXISTS</option><option value="count_all">COUNT(nullable column) → COUNT(*)</option></select></label>
          </div>
          <p>Write the initial application SQL manually, or select a template to fill its SQL, fault type and explanation from the selected query’s correct reference SQL. Review and edit the generated fields before saving.</p>
        </section>
        <section className={styles.section}><div className={styles.sectionHeader}><div><h2>Application queries</h2><p>Choose one faulty query. Every other query should already return its expected results.</p></div><button type="button" className="btn btn-secondary" disabled={value.components.length >= 4 || value.report_style === 'verdict'} onClick={addComponent}><IconPlus size={16} aria-hidden="true" />Add query</button></div>
          {value.report_style === 'verdict' && <p className={styles.info}>This incident uses a single-query verdict. Switch to an investigation report in Overview to add more queries.</p>}
          {value.components.map((component, index) => <section className={styles.itemCard} aria-label={`Query ${index + 1}`} key={component.id}>
            <div className={styles.sectionHeader}><span className={styles.tag}>{value.culprit_component === component.id ? 'Faulty query' : 'Healthy query'}</span><RemoveButton label={`Remove query ${index + 1}`} disabled={value.components.length <= 1} onClick={() => removeComponent(component.id)} /></div>
            <label className={styles.field}>Query name<input required maxLength={100} value={component.label} onChange={event => changeComponent(component.id, { label: event.target.value })} /></label>
            <label className={styles.field}>Purpose<textarea required maxLength={500} value={component.purpose} onChange={event => changeComponent(component.id, { purpose: event.target.value })} /></label>
            <div className={styles.sqlGrid}><label className={styles.field}>Initial application SQL<textarea aria-label="Initial application SQL" className={styles.sqlInput} spellCheck={false} required maxLength={20000} value={component.query} onChange={event => changeComponent(component.id, { query: event.target.value })} /><span>The query students inspect before attempting a repair.</span></label><label className={styles.field}>Correct reference SQL<textarea aria-label="Correct reference SQL" className={styles.sqlInput} spellCheck={false} required maxLength={20000} value={component.reference_query} onChange={event => changeComponent(component.id, { reference_query: event.target.value })} /><span>The reviewed solution, used to validate expected results.</span></label></div>
            <details className={styles.comparisonSettings}><summary>Result comparison settings</summary><label className={styles.check}><input type="checkbox" checked={component.order_sensitive ?? false} onChange={event => changeComponent(component.id, { order_sensitive: event.target.checked })} /> Require rows in the expected order</label><label className={styles.field}>Numeric tolerance<NumberCell label="Numeric tolerance" value={component.numeric_tolerance ?? 0} min={0} max={0.01} onChange={number => changeComponent(component.id, { numeric_tolerance: number })} /><span>Use 0 for exact numbers, or up to 0.01 for rounding differences. Tolerance comparisons support up to 200 result rows.</span></label></details>
          </section>)}
        </section>
        <section className={styles.section}><h2>Explain the fault</h2><label className={styles.field}>Fault type<select value={value.fault_template} onChange={event => update({ fault_template: event.target.value })}>{!faultTemplates.some(([id]) => id === value.fault_template) && <option value={value.fault_template}>Unrecognised fault type — choose a supported type</option>}{faultTemplates.map(([id, label]) => <option value={id} key={id}>{label}</option>)}</select></label><label className={styles.field}>Why the SQL produces the wrong result<textarea aria-label="Why the SQL produces the wrong result" required minLength={10} maxLength={3000} value={value.fault_cause} onChange={event => update({ fault_cause: event.target.value })} /><span>Explain the semantic cause and how a correct repair changes the output. This private explanation is the reference used to automatically grade student explanations after submission.</span></label></section>
      </div>
    </Tabs.Panel>

    <Tabs.Panel value="datasets" data-incident-section="datasets">
      <section className={styles.section}>
        <div className={styles.sectionHeader}><div><h2>Test datasets</h2><p>Use one student example and two to five hidden datasets. Give each dataset distinct records and reviewed expected results.</p></div><button type="button" className="btn btn-secondary" disabled={value.scenarios.length >= 6} onClick={addScenario}><IconPlus size={16} aria-hidden="true" />Add dataset</button></div>
        <div className={styles.datasetLayout}>
          <nav className={styles.datasetList} aria-label="Test datasets">{value.scenarios.map(item => <button type="button" key={item.id} aria-current={scenario?.id === item.id ? 'true' : undefined} onClick={() => setSelectedDataset(item.id)}><strong>{item.label || 'Untitled dataset'}</strong><span>{item.visible ? 'Student example' : 'Hidden test'}</span></button>)}</nav>
          {scenario && <div className={styles.datasetDetail} key={scenario.id}>
            <div className={styles.sectionHeader}><h3>{scenario.label || 'Untitled dataset'}</h3><RemoveButton label="Remove selected dataset" disabled={value.scenarios.length <= 3} onClick={() => removeScenario(scenario.id)} /></div>
            <label className={styles.field}>Dataset name<input required maxLength={100} value={scenario.label} onChange={event => changeScenario(scenario.id, { label: event.target.value })} /></label>
            <label className={styles.check}><input type="radio" name="student-example" checked={scenario.visible} onChange={() => update({ scenarios: value.scenarios.map(item => ({ ...item, visible: item.id === scenario.id })) })} /> Use as the student example</label>
            <p className={styles.help}>{scenario.visible ? 'Students can inspect these records. All other datasets stay hidden.' : 'Hidden datasets check that repairs work beyond the student example.'} Removing the student example assigns another dataset as the example.</p>
            <label className={styles.field}>Dataset records SQL<textarea aria-label="Dataset records SQL" className={styles.sqlInput} spellCheck={false} maxLength={200000} value={scenario.seed_sql} onChange={event => changeScenario(scenario.id, { seed_sql: event.target.value })} /><span>Insert records for this dataset. An empty field tests an empty database.</span></label>
            <div className={styles.outputIntro}><h3>Expected results</h3><p>Enter the result each correct reference query should return. Cell types preserve the difference between text, numbers, booleans and NULL. Text values keep exact spaces.</p></div>
            {value.components.map(component => <ExpectedOutput key={component.id} label={component.label} value={scenario.approved_outputs[component.id] ?? { columns: [], rows: [] }} onChange={output => changeScenario(scenario.id, { approved_outputs: { ...scenario.approved_outputs, [component.id]: output } })} />)}
          </div>}
        </div>
      </section>
    </Tabs.Panel>

    <Tabs.Panel value="hints" data-incident-section="hints">
      <div className={styles.sectionStack}>
        <section className={styles.section}><div className={styles.sectionHeader}><div><h2>Checkpoint hints</h2><p>Write one to four hints. Students reveal them in the order shown.</p></div><button type="button" className="btn btn-secondary" disabled={value.checkpoints.length >= 4} onClick={() => update({ checkpoints: [...value.checkpoints, ''] })}><IconPlus size={16} aria-hidden="true" />Add hint</button></div>{value.checkpoints.map((hint, index) => <div className={styles.listItem} key={index}><label className={styles.field}>Hint {index + 1}<textarea required value={hint} onChange={event => update({ checkpoints: value.checkpoints.map((old, position) => position === index ? event.target.value : old) })} /></label><RemoveButton label={`Remove hint ${index + 1}`} disabled={value.checkpoints.length <= 1} onClick={() => update({ checkpoints: value.checkpoints.filter((_, position) => position !== index) })} /></div>)}</section>
        <section className={styles.section}><div className={styles.sectionHeader}><div><h2>Alternative repairs</h2><p>Optionally record up to three other valid repairs for the faulty query. Validation checks them against every dataset.</p></div><button type="button" className="btn btn-secondary" disabled={(value.alternative_repairs?.length ?? 0) >= 3} onClick={() => update({ alternative_repairs: [...(value.alternative_repairs ?? []), ''] })}><IconPlus size={16} aria-hidden="true" />Add alternative repair</button></div>{!value.alternative_repairs?.length && <p className={styles.emptyState}>No alternative repairs added. The correct reference SQL is enough to get started.</p>}{value.alternative_repairs?.map((repair, index) => <div className={styles.listItem} key={index}><label className={styles.field}>Alternative repair {index + 1}<textarea className={styles.sqlInput} spellCheck={false} required maxLength={20000} value={repair} onChange={event => update({ alternative_repairs: value.alternative_repairs!.map((old, position) => position === index ? event.target.value : old) })} /></label><RemoveButton label={`Remove alternative repair ${index + 1}`} onClick={() => update({ alternative_repairs: value.alternative_repairs!.filter((_, position) => position !== index) })} /></div>)}</section>
      </div>
    </Tabs.Panel>
  </Tabs>;
}
