'use client';

import { useState, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Title,
  Text,
  Stack,
  Group,
  Table,
  Badge,
  ActionIcon,
  Loader,
  Alert,
  TextInput,
  Button,
  Card,
  Modal,
} from '@mantine/core';
import { IconTrash, IconEdit, IconAlertCircle, IconPlus, IconCheck, IconUser, IconUsers, IconUpload, IconRefresh, IconSearch } from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import { modals } from '@mantine/modals';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/common/ProtectedRoute';
import { DashboardLayout } from '@/components/common/DashboardLayout';
import { useAuth } from '@/contexts/AuthContext';
import { UserRole } from '@/types/user.types';
import api from '@/services/api.service';
import { queryKeys } from '@/services/query-keys';

interface WhitelistEntry {
  id: number;
  email: string;
  role: UserRole;
  name: string | null;
  class_group: string | null;
  created_at: string;
}

interface AddForm {
  email: string;
  name: string;
  class_group: string;
}

type RoleSection = {
  role: UserRole;
  label: string;
  color: string;
};

const ROLE_SECTIONS: RoleSection[] = [
  { role: UserRole.ADMIN, label: 'Admin', color: 'red' },
  { role: UserRole.STAFF, label: 'Staff', color: 'blue' },
  { role: UserRole.STUDENT, label: 'Student', color: 'green' },
];

const emptyForm = (): AddForm => ({ email: '', name: '', class_group: '' });

// Coerce an axios/FastAPI error into a displayable string. FastAPI returns 422
// validation errors with `detail` as an array of {type, loc, msg, ...} objects;
// rendering that array directly crashes React (error #31), so flatten it here.
const getErrorMessage = (err: unknown, fallback: string): string => {
  const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    const msg = detail
      .map((d) => (d && typeof d === 'object' && 'msg' in d ? String((d as { msg: unknown }).msg) : String(d)))
      .filter(Boolean)
      .join(', ');
    return msg || fallback;
  }
  if (detail && typeof detail === 'object' && 'msg' in detail) {
    return String((detail as { msg: unknown }).msg);
  }
  return fallback;
};

export default function ManageUsersPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  // Match a whitelist entry against the logged-in admin by email — WhitelistEntry.id
  // and User.id live in different namespaces, so email is the reliable join key.
  const isSelf = (entry: WhitelistEntry) =>
    !!user && entry.email.toLowerCase() === user.email.toLowerCase();
  const [addForm, setAddForm] = useState<Record<UserRole, AddForm>>({
    [UserRole.ADMIN]: emptyForm(),
    [UserRole.STAFF]: emptyForm(),
    [UserRole.STUDENT]: emptyForm(),
  });
  const [adding, setAdding] = useState<Record<UserRole, boolean>>({
    [UserRole.ADMIN]: false,
    [UserRole.STAFF]: false,
    [UserRole.STUDENT]: false,
  });
  const [deleting, setDeleting] = useState<number | null>(null);

  // Filters every role section by email, name, or class group.
  const [search, setSearch] = useState('');

  const [editingEntry, setEditingEntry] = useState<WhitelistEntry | null>(null);
  const [editForm, setEditForm] = useState<{ name: string; class_group: string }>({ name: '', class_group: '' });
  const [savingEdit, setSavingEdit] = useState(false);

  const [uploading, setUploading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [importSummary, setImportSummary] = useState<{
    imported: number;
    updated: number;
    removed: number;
    failed: any[];
  } | null>(null);

  interface ParsedStudent {
    name: string;
    email: string;
    class_group: string | null;
  }
  interface UploadPreview {
    to_add: { email: string; name: string | null; class_group: string | null }[];
    to_update: {
      id: number;
      email: string;
      old_name: string | null;
      new_name: string | null;
      old_class_group: string | null;
      new_class_group: string | null;
    }[];
    to_remove: { id: number; email: string; name: string | null; class_group: string | null }[];
    failed: any[];
    students: ParsedStudent[];
  }
  const [uploadPreview, setUploadPreview] = useState<UploadPreview | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Session-cached (see providers.tsx): revisiting this page serves cache, no refetch.
  const whitelistQuery = useQuery({
    queryKey: queryKeys.whitelist,
    queryFn: async () => (await api.get('/whitelist')).data as WhitelistEntry[],
  });
  const entries = whitelistQuery.data ?? [];
  const loading = whitelistQuery.isLoading;
  const [errorDismissed, setErrorDismissed] = useState(false);
  const error = !errorDismissed && whitelistQuery.error ? 'Failed to load whitelist.' : null;
  const refreshing = whitelistQuery.isFetching;
  const refresh = () => {
    setErrorDismissed(false);
    whitelistQuery.refetch();
  };

  // After a mutation, mark the whitelist cache stale so it re-fetches once.
  const invalidateWhitelist = () => queryClient.invalidateQueries({ queryKey: queryKeys.whitelist });

  const setField = (role: UserRole, field: keyof AddForm, value: string) => {
    setAddForm((prev) => ({
      ...prev,
      [role]: { ...prev[role], [field]: value },
    }));
  };

  const handleAdd = async (role: UserRole) => {
    const form = addForm[role];
    const email = form.email.trim();
    if (!email) return;

    setAdding((prev) => ({ ...prev, [role]: true }));
    try {
      await api.post('/whitelist', {
        email,
        role,
        name: form.name.trim() || null,
        class_group: form.class_group.trim() || null,
      });
      notifications.show({
        title: 'Whitelist updated',
        message: `${email} can now sign in as ${role}.`,
        color: 'green',
        icon: <IconCheck size={16} />,
      });
      setAddForm((prev) => ({ ...prev, [role]: emptyForm() }));
      invalidateWhitelist();
    } catch (err: unknown) {
      notifications.show({
        title: 'Error',
        message: getErrorMessage(err, 'Failed to add entry.'),
        color: 'red',
        icon: <IconAlertCircle size={16} />,
      });
    } finally {
      setAdding((prev) => ({ ...prev, [role]: false }));
    }
  };

  const performDelete = async (entry: WhitelistEntry) => {
    setDeleting(entry.id);
    try {
      await api.delete(`/whitelist/${entry.id}`);
      notifications.show({
        title: 'Removed',
        message: `${entry.email} has been removed from the whitelist.`,
        color: 'orange',
        icon: <IconCheck size={16} />,
      });
      invalidateWhitelist();
    } catch (err: unknown) {
      notifications.show({
        title: 'Error',
        message: getErrorMessage(err, 'Failed to remove entry.'),
        color: 'red',
        icon: <IconAlertCircle size={16} />,
      });
    } finally {
      setDeleting(null);
    }
  };

  const handleDelete = (entry: WhitelistEntry) => {
    // Guard against admins removing their own access.
    if (isSelf(entry)) {
      notifications.show({
        title: "Can't remove yourself",
        message: 'You cannot remove your own account from the whitelist.',
        color: 'orange',
        icon: <IconAlertCircle size={16} />,
      });
      return;
    }

    // Warn before this destructive, irreversible action.
    modals.openConfirmModal({
      title: 'Remove user',
      children: (
        <Text size="sm">
          Are you sure you want to remove <strong><span className="pii">{entry.email}</span></strong> from the whitelist?
          This cannot be undone.
        </Text>
      ),
      labels: { confirm: 'Remove', cancel: 'Cancel' },
      confirmProps: { color: 'red' },
      onConfirm: () => performDelete(entry),
    });
  };

  const handleEditOpen = (entry: WhitelistEntry) => {
    setEditingEntry(entry);
    setEditForm({
      name: entry.name || '',
      class_group: entry.class_group || '',
    });
  };

  const handleEditSave = async () => {
    if (!editingEntry) return;
    setSavingEdit(true);
    try {
      await api.put(`/whitelist/${editingEntry.id}`, {
        name: editForm.name.trim() || null,
        class_group: editForm.class_group.trim() || null,
      });
      notifications.show({
        title: 'User Updated',
        message: `${editingEntry.email} has been updated.`,
        color: 'green',
        icon: <IconCheck size={16} />,
      });
      setEditingEntry(null);
      invalidateWhitelist();
    } catch (err: unknown) {
      notifications.show({
        title: 'Error',
        message: getErrorMessage(err, 'Failed to update entry.'),
        color: 'red',
        icon: <IconAlertCircle size={16} />,
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setUploading(true);
    const formData = new FormData();
    formData.append('file', file);

    try {
      const res = await api.post('/whitelist/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setUploadPreview(res.data);
    } catch (err: unknown) {
      notifications.show({
        title: 'Upload Failed',
        message: getErrorMessage(err, 'An error occurred during file upload.'),
        color: 'red',
        icon: <IconAlertCircle size={16} />,
      });
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleConfirmUpload = async (confirmRemovals: boolean) => {
    if (!uploadPreview) return;
    setConfirming(true);
    try {
      const res = await api.post('/whitelist/upload/confirm', {
        students: uploadPreview.students,
        confirm_removals: confirmRemovals,
      });
      setUploadPreview(null);
      setImportSummary(res.data);
      invalidateWhitelist();
    } catch (err: unknown) {
      notifications.show({
        title: 'Import Failed',
        message: getErrorMessage(err, 'An error occurred while applying the import.'),
        color: 'red',
        icon: <IconAlertCircle size={16} />,
      });
    } finally {
      setConfirming(false);
    }
  };

  const q = search.trim().toLowerCase();
  const getEntriesByRole = (role: UserRole) =>
    entries.filter(
      (e) =>
        e.role === role &&
        (!q ||
          e.email.toLowerCase().includes(q) ||
          (e.name ?? '').toLowerCase().includes(q) ||
          (e.class_group ?? '').toLowerCase().includes(q))
    );

  return (
    <ProtectedRoute requiredRole={UserRole.ADMIN}>
      <DashboardLayout>
        <Stack gap="lg">
          <Group justify="space-between" align="flex-start">
            <div>
              <Title order={2}>User Management</Title>
              <Text mt="sm" c="dimmed">
                Control who can sign in. Only emails on this whitelist can log in via Google SSO.
              </Text>
            </div>
            <Button
              variant="default"
              leftSection={<IconRefresh size={16} />}
              loading={refreshing}
              onClick={refresh}
              title="Reload latest data from the server"
            >
              Refresh
            </Button>
          </Group>

          {error && (
            <Alert icon={<IconAlertCircle size={16} />} color="red" withCloseButton onClose={() => setErrorDismissed(true)}>
              {error}
            </Alert>
          )}

          <TextInput
            leftSection={<IconSearch size={16} />}
            placeholder="Search by email, name, or class group…"
            value={search}
            onChange={(e) => setSearch(e.currentTarget.value)}
          />

          {loading ? (
            <Stack align="center" justify="center" style={{ minHeight: '200px' }}>
              <Loader size="lg" />
            </Stack>
          ) : (
            <Stack gap="xl">
              {ROLE_SECTIONS.map(({ role, label, color }) => {
                const roleEntries = getEntriesByRole(role);
                const form = addForm[role];
                return (
                  <Card key={role} withBorder padding="lg" radius="md">
                    <Stack gap="md">
                      <Group justify="space-between">
                        <Group>
                          <Title order={3}>{label} List</Title>
                          <Badge color={color} size="lg">
                            {roleEntries.length}
                          </Badge>
                        </Group>
                        {role === UserRole.STUDENT && (
                          <Group>
                            <input
                              type="file"
                              accept=".xls,.xlsx"
                              style={{ display: 'none' }}
                              ref={fileInputRef}
                              onChange={handleFileUpload}
                            />
                            <Button
                              leftSection={<IconUpload size={16} />}
                              variant="light"
                              color={color}
                              loading={uploading}
                              onClick={() => fileInputRef.current?.click()}
                            >
                              Upload Excel
                            </Button>
                          </Group>
                        )}
                        {role === UserRole.STAFF && (
                          <Button
                            component={Link}
                            href="/admin/course-roles-management"
                            variant="light"
                            color={color}
                          >
                            Manage Course Instance Roles
                          </Button>
                        )}
                      </Group>

                      {/* Add new entry — three inputs */}
                      <Group gap="sm" align="flex-end">
                        <TextInput
                          label="Email"
                          placeholder="user@example.com"
                          maxLength={255}
                          value={form.email}
                          onChange={(e) => setField(role, 'email', e.currentTarget.value)}
                          onKeyDown={(e) => e.key === 'Enter' && handleAdd(role)}
                          style={{ flex: 2 }}
                          type="email"
                          leftSection={<IconUser size={14} />}
                          required
                        />
                        <TextInput
                          label="Name"
                          placeholder="Full name (optional)"
                          maxLength={255}
                          value={form.name}
                          onChange={(e) => setField(role, 'name', e.currentTarget.value)}
                          onKeyDown={(e) => e.key === 'Enter' && handleAdd(role)}
                          style={{ flex: 2 }}
                        />
                        <TextInput
                          label="Class Group"
                          placeholder="e.g. CS3 (optional)"
                          maxLength={100}
                          value={form.class_group}
                          onChange={(e) => setField(role, 'class_group', e.currentTarget.value)}
                          onKeyDown={(e) => e.key === 'Enter' && handleAdd(role)}
                          style={{ flex: 1 }}
                          leftSection={<IconUsers size={14} />}
                        />
                        <Button
                          leftSection={<IconPlus size={16} />}
                          loading={adding[role]}
                          onClick={() => handleAdd(role)}
                          color={color}
                          style={{ alignSelf: 'flex-end' }}
                        >
                          Add
                        </Button>
                      </Group>

                      {roleEntries.length === 0 ? (
                        <Text c="dimmed" size="sm">
                          No emails in this list.
                        </Text>
                      ) : (
                        <Table striped highlightOnHover>
                          <Table.Thead>
                            <Table.Tr>
                              <Table.Th>Email</Table.Th>
                              <Table.Th>Name</Table.Th>
                              <Table.Th>Class Group</Table.Th>
                              <Table.Th>Added</Table.Th>
                              <Table.Th style={{ width: 60 }}></Table.Th>
                            </Table.Tr>
                          </Table.Thead>
                          <Table.Tbody>
                            {roleEntries.map((entry) => (
                              <Table.Tr key={entry.id}>
                                <Table.Td><span className="pii">{entry.email}</span></Table.Td>
                                <Table.Td>
                                  {entry.name != null ? <span className="pii">{entry.name}</span> : (
                                    <Text c="dimmed" size="sm" fs="italic">—</Text>
                                  )}
                                </Table.Td>
                                <Table.Td>
                                  {entry.class_group ?? (
                                    <Text c="dimmed" size="sm" fs="italic">—</Text>
                                  )}
                                </Table.Td>
                                <Table.Td>
                                  {new Date(entry.created_at).toLocaleDateString()}
                                </Table.Td>
                                <Table.Td>
                                  <Group gap="xs" wrap="nowrap">
                                    <ActionIcon
                                      color="blue"
                                      variant="subtle"
                                      onClick={() => handleEditOpen(entry)}
                                    >
                                      <IconEdit size={16} />
                                    </ActionIcon>
                                    <ActionIcon
                                      color="red"
                                      variant="subtle"
                                      loading={deleting === entry.id}
                                      disabled={isSelf(entry)}
                                      title={isSelf(entry) ? "You can't remove yourself" : undefined}
                                      onClick={() => handleDelete(entry)}
                                    >
                                      <IconTrash size={16} />
                                    </ActionIcon>
                                  </Group>
                                </Table.Td>
                              </Table.Tr>
                            ))}
                          </Table.Tbody>
                        </Table>
                      )}
                    </Stack>
                  </Card>
                );
              })}
            </Stack>
          )}
        </Stack>

        <Modal
          opened={!!editingEntry}
          onClose={() => setEditingEntry(null)}
          title="Edit User"
          centered
        >
          <Stack>
            <TextInput
              label="Email"
              value={editingEntry?.email || ''}
              disabled
            />
            <TextInput
              label="Name"
              placeholder="Full name"
              maxLength={255}
              value={editForm.name}
              onChange={(e) => {
                const value = e.currentTarget.value;
                setEditForm(prev => ({ ...prev, name: value }));
              }}
            />
            <TextInput
              label="Class Group"
              placeholder="e.g. CS3"
              maxLength={100}
              value={editForm.class_group}
              onChange={(e) => {
                const value = e.currentTarget.value;
                setEditForm(prev => ({ ...prev, class_group: value }));
              }}
            />
            <Group justify="flex-end" mt="md">
              <Button variant="default" onClick={() => setEditingEntry(null)}>
                Cancel
              </Button>
              <Button loading={savingEdit} onClick={handleEditSave}>
                Save
              </Button>
            </Group>
          </Stack>
        </Modal>

        <Modal
          opened={!!uploadPreview}
          onClose={() => setUploadPreview(null)}
          title="Review Import"
          centered
          size="lg"
        >
          {uploadPreview && (
            <Stack>
              <Text size="sm" c="dimmed">
                Review the changes below before applying them. This cannot be undone.
              </Text>

              {uploadPreview.to_add.length > 0 && (
                <Alert icon={<IconCheck size={16} />} color="green" title={`${uploadPreview.to_add.length} to add`}>
                  <Stack gap="xs" style={{ maxHeight: 150, overflowY: 'auto' }}>
                    {uploadPreview.to_add.map((s, i) => (
                      <Text key={i} size="sm">• <span className="pii">{s.email}</span> — {s.name ? <span className="pii">{s.name}</span> : '—'} ({s.class_group || '—'})</Text>
                    ))}
                  </Stack>
                </Alert>
              )}

              {uploadPreview.to_update.length > 0 && (
                <Alert icon={<IconEdit size={16} />} color="blue" title={`${uploadPreview.to_update.length} to update`}>
                  <Stack gap="xs" style={{ maxHeight: 150, overflowY: 'auto' }}>
                    {uploadPreview.to_update.map((s, i) => (
                      <Text key={i} size="sm">
                        • <span className="pii">{s.email}</span>: {s.old_name ? <span className="pii">{s.old_name}</span> : '—'} → {s.new_name ? <span className="pii">{s.new_name}</span> : '—'}, {s.old_class_group || '—'} → {s.new_class_group || '—'}
                      </Text>
                    ))}
                  </Stack>
                </Alert>
              )}

              {uploadPreview.to_remove.length > 0 && (
                <Alert icon={<IconAlertCircle size={16} />} color="red" title={`${uploadPreview.to_remove.length} to remove (not in sheet)`}>
                  <Stack gap="xs" style={{ maxHeight: 150, overflowY: 'auto' }}>
                    {uploadPreview.to_remove.map((s, i) => (
                      <Text key={i} size="sm">• <span className="pii">{s.email}</span> — {s.name ? <span className="pii">{s.name}</span> : '—'} ({s.class_group || '—'})</Text>
                    ))}
                  </Stack>
                </Alert>
              )}

              {uploadPreview.failed.length > 0 && (
                <Alert icon={<IconAlertCircle size={16} />} color="orange" title={`${uploadPreview.failed.length} rows skipped (invalid data)`}>
                  <Stack gap="xs" style={{ maxHeight: 150, overflowY: 'auto' }}>
                    {uploadPreview.failed.map((f, i) => (
                      <Text key={i} size="sm">• <span className="pii">{f.email}</span>: {f.reason}</Text>
                    ))}
                  </Stack>
                </Alert>
              )}

              {uploadPreview.to_add.length === 0 && uploadPreview.to_update.length === 0 && uploadPreview.to_remove.length === 0 && (
                <Text size="sm" c="dimmed">No changes detected — the whitelist already matches this sheet.</Text>
              )}

              <Group justify="flex-end">
                <Button variant="default" onClick={() => setUploadPreview(null)} disabled={confirming}>
                  Cancel
                </Button>
                {uploadPreview.to_remove.length > 0 && (
                  <Button
                    variant="light"
                    loading={confirming}
                    onClick={() => handleConfirmUpload(false)}
                  >
                    Add &amp; Update Only
                  </Button>
                )}
                <Button
                  color={uploadPreview.to_remove.length > 0 ? 'red' : undefined}
                  loading={confirming}
                  disabled={
                    uploadPreview.to_add.length === 0 &&
                    uploadPreview.to_update.length === 0 &&
                    uploadPreview.to_remove.length === 0
                  }
                  onClick={() => handleConfirmUpload(true)}
                >
                  {uploadPreview.to_remove.length > 0 ? 'Confirm All (Incl. Removals)' : 'Confirm'}
                </Button>
              </Group>
            </Stack>
          )}
        </Modal>

        <Modal
          opened={!!importSummary}
          onClose={() => setImportSummary(null)}
          title="Import Complete"
          centered
          size="lg"
        >
          {importSummary && (
            <Stack>
              <Alert icon={<IconCheck size={16} />} color="green">
                {importSummary.imported} added, {importSummary.updated} updated, {importSummary.removed} removed.
              </Alert>
              {importSummary.failed.length > 0 && (
                <Alert icon={<IconAlertCircle size={16} />} color="red" title={`${importSummary.failed.length} Failed`}>
                  <Stack gap="xs" style={{ maxHeight: 150, overflowY: 'auto' }}>
                    {importSummary.failed.map((f, i) => (
                      <Text key={i} size="sm">• <span className="pii">{f.email}</span>: {f.reason}</Text>
                    ))}
                  </Stack>
                </Alert>
              )}
              <Group justify="flex-end">
                <Button onClick={() => setImportSummary(null)}>Close</Button>
              </Group>
            </Stack>
          )}
        </Modal>
      </DashboardLayout>
    </ProtectedRoute>
  );
}
