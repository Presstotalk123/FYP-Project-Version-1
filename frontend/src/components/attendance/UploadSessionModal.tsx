'use client';

import { useState } from 'react';
import { notifications } from '@mantine/notifications';
import { attendanceService } from '@/services/attendance.service';
import { errorDetail } from '@/components/quests/quest-format';
import type { TutorialSessionDetail, TutorialSessionSummary, WooclapPreview } from '@/types/attendance.types';
import { todayInputValue } from './attendance-format';

const labelStyle: React.CSSProperties = { fontSize: 13, fontWeight: 700, color: 'var(--brand-charcoal)' };
const helpStyle: React.CSSProperties = { fontSize: 12, color: 'var(--text-muted)', margin: 0 };

function nextFreeWeek(sessions: TutorialSessionSummary[], group: string): number {
  const weeks = sessions.filter((s) => s.class_group === group).map((s) => s.week);
  return weeks.length ? Math.max(...weeks) + 1 : 1;
}

/**
 * Upload one Wooclap results file as a draft session. Choosing the file reads it
 * once (nothing is saved) to pre-fill the group from the students it lists.
 */
export function UploadSessionModal({ groups, sessions, defaultGroup, onClose, onCreated }: {
  groups: string[];
  sessions: TutorialSessionSummary[];
  defaultGroup: string;
  onClose: () => void;
  onCreated: (session: TutorialSessionDetail) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<WooclapPreview | null>(null);
  const [reading, setReading] = useState(false);
  const [group, setGroup] = useState(defaultGroup);
  const [week, setWeek] = useState(defaultGroup ? nextFreeWeek(sessions, defaultGroup) : 1);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(todayInputValue());
  const [saving, setSaving] = useState(false);

  const chooseGroup = (g: string) => {
    setGroup(g);
    if (g) setWeek(nextFreeWeek(sessions, g));
  };

  const chooseFile = async (f: File | null) => {
    setFile(f);
    setPreview(null);
    if (!f) return;
    setReading(true);
    try {
      const p = await attendanceService.preview(f);
      setPreview(p);
      if (p.suggested_class_group && !group) chooseGroup(p.suggested_class_group);
    } catch (err) {
      setFile(null);
      notifications.show({ title: 'Error', message: errorDetail(err, 'Could not read the file'), color: 'red' });
    } finally {
      setReading(false);
    }
  };

  const taken = sessions.find((s) => s.class_group === group && s.week === week);
  const canSave = !!file && !!preview && !!group && week >= 1 && !taken && !saving;

  const save = async () => {
    if (!file || !canSave) return;
    setSaving(true);
    try {
      const created = await attendanceService.createSession({
        file, class_group: group, week, title: title.trim() || undefined, session_date: date || undefined,
      });
      notifications.show({ title: 'Success', message: `W${week} for ${group} saved as a draft`, color: 'green' });
      onCreated(created);
    } catch (err) {
      notifications.show({ title: 'Error', message: errorDetail(err, 'Failed to upload the file'), color: 'red' });
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="upload-session-title">
      <div className="modal" style={{ width: 560 }}>
        <h3 id="upload-session-title">Upload Wooclap Results</h3>
        <p>Upload the .xlsx results file Wooclap exports for one tutorial group. It is saved as a draft for you to check before students see it.</p>

        <div style={{ display: 'grid', gap: 16, marginBottom: 20 }}>
          <div style={{ display: 'grid', gap: 6 }}>
            <label htmlFor="session-file" style={labelStyle}>
              Results file <span style={{ color: 'var(--error)' }}>*</span>
            </label>
            <input id="session-file" className="da-input" type="file" accept=".xlsx" disabled={reading || saving}
              onChange={(e) => chooseFile(e.target.files?.[0] ?? null)} />
            {reading && <p style={helpStyle}>Reading the file…</p>}
            {preview && (
              <p style={helpStyle}>
                {preview.participant_count} participants · {preview.matched_count} Akela students · {preview.question_count} questions
              </p>
            )}
          </div>

          {preview && preview.rows_without_email > 0 && (
            <div className="da-alert alert-warn">
              <strong>Participants without an email</strong>
              <span>
                {preview.rows_without_email} {preview.rows_without_email === 1 ? 'participant' : 'participants'} joined
                without an email and can&apos;t be matched to a student.
              </span>
            </div>
          )}
          {preview && preview.duplicate_emails > 0 && (
            <div className="da-alert alert-warn">
              <strong>Repeated emails</strong>
              <span>{preview.duplicate_emails} repeated {preview.duplicate_emails === 1 ? 'row was' : 'rows were'} skipped; the first row for each email is kept.</span>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
            <div style={{ display: 'grid', gap: 6 }}>
              <label htmlFor="session-group" style={labelStyle}>
                Tutorial group <span style={{ color: 'var(--error)' }}>*</span>
              </label>
              <select id="session-group" className="da-select" value={group} onChange={(e) => chooseGroup(e.target.value)}>
                <option value="">Choose a group</option>
                {groups.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            </div>
            <div style={{ display: 'grid', gap: 6 }}>
              <label htmlFor="session-week" style={labelStyle}>
                Week <span style={{ color: 'var(--error)' }}>*</span>
              </label>
              <input id="session-week" className="da-input" type="number" min={1} max={52} value={week}
                onChange={(e) => setWeek(Math.min(52, Math.max(1, Number(e.target.value) || 1)))} />
            </div>
            <div style={{ display: 'grid', gap: 6 }}>
              <label htmlFor="session-title" style={labelStyle}>Title</label>
              <input id="session-title" className="da-input" type="text" maxLength={255} placeholder="e.g. Joins"
                value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div style={{ display: 'grid', gap: 6 }}>
              <label htmlFor="session-date" style={labelStyle}>Date</label>
              <input id="session-date" className="da-input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
          </div>

          {preview?.suggested_class_group && group && preview.suggested_class_group !== group && (
            <div className="da-alert alert-warn">
              <strong>Check the group</strong>
              <span>Most students in this file are in {preview.suggested_class_group}, not {group}.</span>
            </div>
          )}
          {taken && (
            <div className="da-alert alert-error">
              <strong>Week already uploaded</strong>
              <span>W{week} for {group} already exists ({taken.status}). Delete it first to upload this week again.</span>
            </div>
          )}
        </div>

        <div className="button-row">
          <button className="btn btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
          <button className="btn btn-brand" onClick={save} disabled={!canSave}>{saving ? 'Uploading…' : 'Upload'}</button>
        </div>
      </div>
    </div>
  );
}
