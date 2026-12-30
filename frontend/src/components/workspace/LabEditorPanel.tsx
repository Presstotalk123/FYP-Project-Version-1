'use client';

import { useEffect, useRef, useState } from 'react';
import { Box } from '@mantine/core';
import dynamic from 'next/dynamic';
import type { OnMount } from '@monaco-editor/react';
import { trackClipboardEditor } from '@/hooks/use-block-external-paste';

const Editor = dynamic(() => import('@monaco-editor/react'), { ssr: false });

/* ── SVG icons ── */
const IconPlay = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polygon points="5 3 19 12 5 21 5 3"/>
  </svg>
);
const IconTrash = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
    <path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
  </svg>
);
const IconEye = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z"/><circle cx="12" cy="12" r="3"/>
  </svg>
);

interface LabEditorPanelProps {
  query: string;
  onQueryChange: (query: string) => void;
  onExecute: () => void;
  onClear: () => void;
  isExecuting: boolean;
  executionTime: number | null;
  labType?: 'sql' | 'graph';
  isCoolingDown?: boolean;
  /** True while the "Ask Bagheera" chat tab is open — the AI tutor can see this query. */
  isBagheeraActive?: boolean;
  /** Hides Monaco's context menu, whose Paste bypasses [[use-block-external-paste]]. */
  disableContextMenu?: boolean;
  /** The run button's label; the What-If schema editor builds rather than runs. */
  runLabel?: string;
  /** What-If: scroll to and mark this table's CREATE TABLE statement (an
   *  incident the student picked). Unset, the editor behaves as everywhere else. */
  markTable?: string | null;
}

type MonacoEditor = Parameters<OnMount>[0];

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function LabEditorPanel({
  query,
  onQueryChange,
  onExecute,
  onClear,
  isExecuting,
  executionTime,
  labType = 'sql',
  isCoolingDown = false,
  isBagheeraActive = false,
  disableContextMenu = false,
  runLabel = 'Run Query',
  markTable,
}: LabEditorPanelProps) {
  const editorRef = useRef<MonacoEditor | null>(null);
  const marks = useRef<{ clear: () => void } | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const editor = editorRef.current;
    marks.current?.clear();
    marks.current = null;
    const model = editor?.getModel();
    if (!editor || !model || !markTable) return;
    const pattern = new RegExp(
      `create\\s+table\\s+(if\\s+not\\s+exists\\s+)?[\\["'\`]?${escapeRegExp(markTable)}[\\]"'\`]?(\\s|\\()`, 'i');
    const lines = model.getLinesContent();
    const start = lines.findIndex((line) => pattern.test(line + ' '));
    if (start < 0) return;
    let end = start;
    while (end < lines.length - 1 && !lines[end].includes(';')) end += 1;
    marks.current = editor.createDecorationsCollection([{
      range: { startLineNumber: start + 1, startColumn: 1, endLineNumber: end + 1, endColumn: 1 },
      options: { isWholeLine: true, className: 'whatif-sql-mark', linesDecorationsClassName: 'whatif-sql-mark-gutter' },
    }]);
    editor.revealLinesInCenterIfOutsideViewport(start + 1, end + 1);
    // Only when the pick changes: re-marking on every keystroke would scroll
    // the editor away from where the student is typing.
  }, [markTable, mounted]);

  return (
    <div
      className={isBagheeraActive ? 'bagheera-watching' : undefined}
      style={{ height: '100%', display: 'flex', flexDirection: 'column', gap: 0 }}
    >
      {/* Toolbar */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '8px 12px',
        borderBottom: '1px solid var(--border)',
        flexShrink: 0,
        background: 'var(--surface)',
      }}>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className="btn btn-brand"
            style={{ minHeight: 32, padding: '0 12px', fontSize: 13 }}
            onClick={onExecute}
            disabled={isExecuting || isCoolingDown}
          >
            <IconPlay />
            {isExecuting ? 'Running…' : runLabel}
          </button>
          <button
            className="btn btn-secondary"
            style={{ minHeight: 32, padding: '0 12px', fontSize: 13 }}
            onClick={onClear}
          >
            <IconTrash />
            Clear
          </button>
          {isCoolingDown && (
            <span style={{ fontSize: 13, color: 'var(--text-muted, #888)', alignSelf: 'center' }}>
              Please wait before running another query
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {isBagheeraActive && (
            <span
              className="badge"
              style={{ background: '#eff6ff', color: 'var(--info)', border: '1px solid #bfdbfe', display: 'flex', alignItems: 'center', gap: 4 }}
              title="Bagheera can see this query"
            >
              <IconEye /> Bagheera is watching
            </span>
          )}
          {executionTime !== null && (
            <span className="badge neutral">{executionTime.toFixed(2)}ms</span>
          )}
        </div>
      </div>

      {/* Editor */}
      <Box style={{ flex: 1, overflow: 'hidden' }}>
        <Editor
          height="100%"
          language={labType === 'graph' ? 'cypher' : 'sql'}
          theme="vs-dark"
          value={query}
          onChange={(value) => onQueryChange(value || '')}
          onMount={(editor, monaco) => {
            editorRef.current = editor;
            setMounted(true);
            trackClipboardEditor(editor, monaco);
          }}
          options={{
            minimap: { enabled: false },
            fontSize: 14,
            lineNumbers: 'on',
            scrollBeyondLastLine: false,
            automaticLayout: true,
            fixedOverflowWidgets: true,
            quickSuggestions: false,
            suggestOnTriggerCharacters: false,
            wordBasedSuggestions: 'off',
            contextmenu: !disableContextMenu,
          }}
        />
      </Box>
    </div>
  );
}
