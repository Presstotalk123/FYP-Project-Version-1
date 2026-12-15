'use client';

import { Fragment, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge, Button, Card, Group, Loader, Modal, NumberInput, Select, Stack, Table, Text, TextInput, Textarea, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconPlus, IconTrash } from '@tabler/icons-react';
import { DashboardLayout } from '@/components/common/DashboardLayout';
import { ProtectedRoute } from '@/components/common/ProtectedRoute';
import { useAuth } from '@/contexts/AuthContext';
import { UserRole, CourseInstanceRole } from '@/types/user.types';
import { fttClassesService } from '@/services/ftt/classes.service';
import api from '@/services/api.service';

type Entry = { id: number; date: string; hours: number; class_details: string; week_number: number; description: string | null };
type Sheet = { id: number; created_by_staff_id: number; status: string; total_hours: number; approver_staff_id: number; rejection_reason: string | null; entries: Entry[]; logs: Array<{id:number;action:string;details:string|null;action_timestamp:string}> };
type Approver = { id: number; name: string | null; email: string };
type EntryForm = { date: string; hours: number | ''; class_details: string; week_number: number | ''; description: string };
const emptyForm: EntryForm = { date: new Date().toISOString().slice(0, 10), hours: '', class_details: '', week_number: '', description: '' };
const statusColor: Record<string, string> = { draft: 'gray', submitted: 'blue', pending_approval: 'blue', approved: 'green', rejected: 'red' };

function formatHistoryTimestamp(timestamp: string): string {
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(timestamp);
  const date = new Date(hasTimezone ? timestamp : `${timestamp}Z`);
  if (Number.isNaN(date.getTime())) return timestamp;
  return date.toLocaleString('en-GB', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: 'numeric', minute: '2-digit', hour12: true,
  });
}

export default function FttTimesheetsPage() {
  const { user, selectedCourseAssignment } = useAuth();
  const queryClient = useQueryClient();
  const role = selectedCourseAssignment?.course_role;
  const assignment = user?.role === UserRole.STAFF && [CourseInstanceRole.COURSE_COORDINATOR, CourseInstanceRole.TUTOR, CourseInstanceRole.TA, CourseInstanceRole.LAB_TECH].includes(role as CourseInstanceRole) ? selectedCourseAssignment : null;
  const instanceId = assignment?.course_instance_id;
  const assignmentParams = { course_instance_id: instanceId, staff_assignment_id: assignment?.id };
  const [expanded, setExpanded] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [approver, setApprover] = useState<string | null>(null);
  const [approverSheet, setApproverSheet] = useState<Sheet | null>(null);
  const [entryOpen, setEntryOpen] = useState<number | null>(null);
  const [form, setForm] = useState<EntryForm>(emptyForm);
  const [editing, setEditing] = useState<{ sheetId: number; entry: Entry } | null>(null);
  const sheetsQuery = useQuery({ queryKey: ['ftt','timesheets',instanceId,assignment?.id], queryFn: async () => (await api.get<Sheet[]>('/timesheets',{params:assignmentParams})).data, enabled: !!instanceId && !!assignment?.id });
  const approversQuery = useQuery({ queryKey: ['ftt','timesheet-approvers',instanceId,assignment?.id], queryFn: async () => (await api.get<Approver[]>('/timesheets/approvers',{params:assignmentParams})).data, enabled: !!instanceId && !!assignment?.id });
  const classesQuery = useQuery({ queryKey: ['ftt','timesheet-classes',instanceId], queryFn: () => fttClassesService.getClasses(instanceId!), enabled: !!instanceId });
  const refresh = () => queryClient.invalidateQueries({queryKey:['ftt','timesheets',instanceId,assignment?.id]});
  const createMutation = useMutation({ mutationFn: async () => (await api.post<Sheet>('/timesheets',null,{params:{...assignmentParams,approver_staff_id:Number(approver)}})).data, onSuccess: (sheet) => { setCreateOpen(false); setExpanded(sheet.id); void refresh(); }, onError: () => notifications.show({color:'red',message:'Could not create timesheet.'}) });
  const updateApprover = useMutation({ mutationFn: async () => (await api.patch<Sheet>(`/timesheets/${approverSheet?.id}/approver`,null,{params:{...assignmentParams,approver_staff_id:Number(approver)}})).data, onSuccess: () => { setApproverSheet(null); void refresh(); }, onError: () => notifications.show({color:'red',message:'Could not update approver.'}) });
  const saveEntry = useMutation({ mutationFn: async () => { const body = {...form,hours:Number(form.hours),week_number:Number(form.week_number)}; if(editing) return (await api.patch(`/timesheets/${editing.sheetId}/entries/${editing.entry.id}`,body,{params:assignmentParams})).data; return (await api.post(`/timesheets/${entryOpen}/entries`,body,{params:assignmentParams})).data; }, onSuccess: () => { setEntryOpen(null);setEditing(null);setForm(emptyForm);void refresh(); }, onError: () => notifications.show({color:'red',message:'Could not save hours entry.'}) });
  const deleteEntry = async (sheetId:number,entryId:number) => { try { await api.delete(`/timesheets/${sheetId}/entries/${entryId}`,{params:assignmentParams}); await refresh(); } catch { notifications.show({color:'red',message:'Could not delete entry.'}); } };
  const submit = async (sheetId:number) => { try { await api.post(`/timesheets/${sheetId}/submit`,null,{params:assignmentParams}); await refresh(); notifications.show({color:'green',message:'Timesheet submitted.'}); } catch { notifications.show({color:'red',message:'Could not submit timesheet. Add at least one entry first.'}); } };
  const openEntry = (sheetId:number, entry?:Entry) => { setEditing(entry ? {sheetId,entry} : null); setEntryOpen(sheetId); setForm(entry ? {date:entry.date,hours:entry.hours,class_details:entry.class_details,week_number:entry.week_number,description:entry.description ?? ''} : emptyForm); };
  const editable = (s:Sheet) => ['draft','rejected'].includes(s.status);
  return <ProtectedRoute requiredRole={UserRole.STAFF}><DashboardLayout><Stack gap="lg">
    <div><Title order={2}>{role === CourseInstanceRole.COURSE_COORDINATOR ? 'Timesheet Management' : 'My Timesheets'}</Title><Text c="dimmed" mt="xs">{role === CourseInstanceRole.COURSE_COORDINATOR ? 'Review, approve, or reject assigned timesheets.' : 'Create, complete and submit your tutor or TA hours.'}</Text></div>
    {!assignment ? <Alert color="red" title="FTT course role required">Select an assigned FTT course offering from the navigation bar.</Alert> : role === CourseInstanceRole.COURSE_COORDINATOR ? <CoordinatorTimesheets instanceId={instanceId!} courseCode={assignment.course_code} period={`${assignment.academic_year} ${assignment.semester}`} /> : <>
      <Group><Text fw={600}>{assignment.course_code} · {assignment.academic_year} · {assignment.semester}</Text><Button leftSection={<IconPlus size={16}/>} onClick={()=>{setApprover(null);setCreateOpen(true);}}>Add Course Timesheet</Button></Group>
      {sheetsQuery.isLoading ? <Loader/> : sheetsQuery.isError ? <Alert color="red">Could not load timesheets. Check that the timesheet API is available.</Alert> : (sheetsQuery.data ?? []).length===0 ? <Card withBorder><Text c="dimmed">No timesheets yet. Create a course timesheet to start logging hours.</Text></Card> : (sheetsQuery.data ?? []).map((sheet)=> <Card key={sheet.id} withBorder padding={0}>
        <Group justify="space-between" p="md"><Group><Button variant="subtle" size="compact-xs" onClick={()=>setExpanded(expanded===sheet.id?null:sheet.id)}>{expanded===sheet.id?'−':'+'}</Button><Text fw={600}>{assignment.course_code}</Text><Text>{assignment.academic_year} {assignment.semester}</Text><Text fw={500}>{sheet.total_hours.toFixed(2)} hrs</Text><Badge color={statusColor[sheet.status]??'gray'}>{sheet.status.toUpperCase()}</Badge><Text size="sm">Approver: {(approversQuery.data??[]).find(a=>a.id===sheet.approver_staff_id)?.name || (approversQuery.data??[]).find(a=>a.id===sheet.approver_staff_id)?.email || 'Unknown'}</Text></Group><Group>{editable(sheet)&&<Button size="xs" variant="default" onClick={()=>{setApprover(String(sheet.approver_staff_id));setApproverSheet(sheet);}}>Manage Approvers</Button>}{sheet.status==='rejected'&&<Button size="xs" onClick={()=>submit(sheet.id)}>Resubmit</Button>}{sheet.status==='draft'&&<Button size="xs" onClick={()=>submit(sheet.id)}>Submit</Button>}</Group></Group>
        {expanded===sheet.id&&<Stack p="md" pt={0}>{sheet.status==='rejected'&&<Alert color="red" title="Timesheet Rejected">{sheet.rejection_reason || 'Please update the entries and resubmit.'}</Alert>}
          <Group><Button size="xs" leftSection={<IconPlus size={14}/>} disabled={!editable(sheet)} onClick={()=>openEntry(sheet.id)}>Log Hours for {assignment.course_code}</Button></Group>
          <Table.ScrollContainer minWidth={650}><Table striped><Table.Thead><Table.Tr><Table.Th>Date</Table.Th><Table.Th>Week</Table.Th><Table.Th>Class Details</Table.Th><Table.Th>Hours</Table.Th><Table.Th>Description</Table.Th><Table.Th>Actions</Table.Th></Table.Tr></Table.Thead><Table.Tbody>{sheet.entries.map(entry=><Table.Tr key={entry.id}><Table.Td>{new Date(entry.date+'T00:00:00').toLocaleDateString('en-GB')}</Table.Td><Table.Td>{entry.week_number}</Table.Td><Table.Td>{entry.class_details}</Table.Td><Table.Td>{entry.hours.toFixed(2)}</Table.Td><Table.Td>{entry.description||'—'}</Table.Td><Table.Td><Group gap="xs"><Button size="compact-xs" variant="default" disabled={!editable(sheet)} onClick={()=>openEntry(sheet.id,entry)}>Edit</Button><Button size="compact-xs" color="red" variant="light" disabled={!editable(sheet)} onClick={()=>deleteEntry(sheet.id,entry.id)}><IconTrash size={14}/></Button></Group></Table.Td></Table.Tr>)}</Table.Tbody></Table></Table.ScrollContainer>
          <Text fw={600} size="sm">History Log</Text>{sheet.logs.map(log=><Text key={log.id} size="sm" c="dimmed">{log.action.replaceAll('_',' ')}{log.details?`: ${log.details}`:''} · {formatHistoryTimestamp(log.action_timestamp)}</Text>)}
        </Stack>}</Card>)}
    </>}
    <Modal opened={createOpen} onClose={()=>setCreateOpen(false)} title="Add Course Timesheet"><Stack><Select label="Approver" placeholder="Select course coordinator" data={(approversQuery.data??[]).map(a=>({value:String(a.id),label:a.name?`${a.name} (${a.email})`:a.email}))} value={approver} onChange={setApprover} searchable required/><Button disabled={!approver||createMutation.isPending} loading={createMutation.isPending} onClick={()=>createMutation.mutate()}>Create Timesheet</Button></Stack></Modal>
    <Modal opened={approverSheet!==null} onClose={()=>setApproverSheet(null)} title="Manage Approver"><Stack><Select label="Approver" placeholder="Select course coordinator" data={(approversQuery.data??[]).map(a=>({value:String(a.id),label:a.name?`${a.name} (${a.email})`:a.email}))} value={approver} onChange={setApprover} searchable required/><Group justify="flex-end"><Button variant="default" onClick={()=>setApproverSheet(null)}>Cancel</Button><Button disabled={!approver||updateApprover.isPending} loading={updateApprover.isPending} onClick={()=>updateApprover.mutate()}>Save Approver</Button></Group></Stack></Modal>
    <Modal opened={entryOpen!==null} onClose={()=>{setEntryOpen(null);setEditing(null);}} title={`Log Hours for ${assignment?.course_code??''}`}><Stack><Select label="Class group" placeholder="Select class" searchable data={(classesQuery.data??[]).map(c=>({value:`${c.class_type.toUpperCase()} - ${c.class_group}`,label:`${c.class_type.toUpperCase()} · ${c.class_group}`}))} value={form.class_details} onChange={v=>setForm({...form,class_details:v??''})} required/><TextInput type="date" label="Date" value={form.date} onChange={e=>setForm({...form,date:e.currentTarget.value})} required/><NumberInput label="Academic week" placeholder="e.g. 5 (Week 1–13)" min={1} max={13} value={form.week_number} onChange={v=>setForm({...form,week_number:typeof v==='number'?v:''})} required/><NumberInput label="Hours worked" min={0.01} decimalScale={2} value={form.hours} onChange={v=>setForm({...form,hours:typeof v==='number'?v:''})} required/><Textarea label="Description (optional)" minRows={3} value={form.description} onChange={e=>setForm({...form,description:e.currentTarget.value})}/><Group justify="flex-end"><Button variant="default" onClick={()=>{setEntryOpen(null);setEditing(null);}}>Cancel</Button><Button loading={saveEntry.isPending} disabled={!form.date||!form.hours||!form.week_number||!form.class_details} onClick={()=>saveEntry.mutate()}>{editing?'Save':'Add'}</Button></Group></Stack></Modal>
  </Stack></DashboardLayout></ProtectedRoute>;
}

function CoordinatorEntryGroups({ entries }: { entries: Entry[] }) {
  const [openGroups, setOpenGroups] = useState<string[]>([]);
  const groups = [...entries.reduce((map, entry) => {
    const group = map.get(entry.class_details) ?? [];
    group.push(entry);
    map.set(entry.class_details, group);
    return map;
  }, new Map<string, Entry[]>()).entries()];
  return <Stack gap="md">{groups.map(([classDetails, groupEntries]) => <div key={classDetails}>
    <Button variant="subtle" color="dark" fullWidth justify="flex-start" onClick={() => setOpenGroups(current => current.includes(classDetails) ? current.filter(item => item !== classDetails) : [...current, classDetails])}>
      {openGroups.includes(classDetails) ? '⌄' : '›'}&nbsp; {classDetails} (Total: {groupEntries.reduce((total, entry) => total + entry.hours, 0).toFixed(2)} hours)
    </Button>
    {openGroups.includes(classDetails) && <Stack gap="xs" mt="md">{groupEntries.map(entry => <Group key={entry.id} justify="space-between" wrap="wrap" px="md">
      <Text><Text span c="dimmed">Date: </Text>{new Date(entry.date+'T00:00:00').toLocaleDateString('en-GB')}</Text>
      <Text><Text span c="dimmed">Week: </Text>{entry.week_number}</Text>
      <Text><Text span c="dimmed">Hours: </Text>{entry.hours.toFixed(2)}</Text>
      <Text><Text span c="dimmed">Desc: </Text>{entry.description || '—'}</Text>
    </Group>)}</Stack>}
  </div>)}</Stack>;
}

function CoordinatorTimesheets({ instanceId, courseCode, period }: { instanceId: number; courseCode: string; period: string }) {
  const client = useQueryClient();
  const [staffFilter, setStaffFilter] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [rejectSheet, setRejectSheet] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const query = useQuery({queryKey:['ftt','coordinator-timesheets',instanceId],queryFn:async()=> (await api.get<Array<Sheet & {staff_name:string;staff_email:string;staff_role:string}>>('/timesheets/coordinator',{params:{course_instance_id:instanceId}})).data});
  const rows=query.data??[];
  const pending=rows.filter(s=>s.status==='submitted');
  const visible=rows.filter(s=>!staffFilter||String(s.created_by_staff_id)===staffFilter);
  const refresh=()=>client.invalidateQueries({queryKey:['ftt','coordinator-timesheets',instanceId]});
  const act=async(id:number,action:string,why?:string)=>{try{await api.post(`/timesheets/${id}/decision`,{action,reason:why},{params:{course_instance_id:instanceId}});setRejectSheet(null);setReason('');setSelected(selected.filter(item=>item!==id));await refresh();notifications.show({color:'green',message:`Timesheet ${({approve:'approved',reject:'rejected',undo_rejection:'reopened',revoke:'approval revoked'} as Record<string,string>)[action]}.`});}catch{notifications.show({color:'red',message:'Could not apply timesheet decision.'});}};
  const approveSelected=async()=>{for(const id of selected)await act(id,'approve');setSelected([]);};
  const staffOptions=[...new Map(rows.map(s=>[String(s.created_by_staff_id),{name:s.staff_name,role:s.staff_role}])).entries()].map(([value,staff])=>({value,label:`${staff.name} (${staff.role==='ta'?'TA':'Tutor'})`}));
  return <Stack gap="lg"><Card withBorder><Stack><Title order={4}>Approve submitted tutor or teaching assistant timesheets</Title><Group><Text fw={500}>{courseCode} · {period}</Text><Select placeholder="Filter by TA or Tutor" data={staffOptions} value={staffFilter} onChange={setStaffFilter} clearable searchable/><Button disabled={!selected.length} onClick={approveSelected}>Approve Selected ({selected.length})</Button></Group></Stack></Card>
    {query.isLoading?<Loader/>:query.isError?<Alert color="red">Could not load coordinator timesheets.</Alert>:visible.length===0?<Card withBorder><Text c="dimmed">No timesheets assigned to you.</Text></Card>:<Card withBorder padding={0}><Table.ScrollContainer minWidth={950}><Table striped><Table.Thead><Table.Tr><Table.Th><input aria-label="Select all submitted" type="checkbox" checked={pending.length>0&&pending.every(s=>selected.includes(s.id))} onChange={e=>setSelected(e.currentTarget.checked?pending.map(s=>s.id):[])}/></Table.Th><Table.Th>Tutor or TA</Table.Th><Table.Th>Course Code</Table.Th><Table.Th>Period</Table.Th><Table.Th>Total Hours / Details</Table.Th><Table.Th>Status</Table.Th><Table.Th>Action</Table.Th></Table.Tr></Table.Thead><Table.Tbody>{visible.map(sheet=><Fragment key={sheet.id}><Table.Tr><Table.Td><input aria-label={`Select ${sheet.staff_name}`} type="checkbox" disabled={sheet.status!=='submitted'} checked={selected.includes(sheet.id)} onChange={e=>setSelected(e.currentTarget.checked?[...selected,sheet.id]:selected.filter(id=>id!==sheet.id))}/></Table.Td><Table.Td>{sheet.staff_name}</Table.Td><Table.Td>{courseCode}</Table.Td><Table.Td>{period}</Table.Td><Table.Td>{sheet.total_hours.toFixed(2)} hrs <Button size="compact-xs" variant="default" onClick={()=>setExpanded(expanded===sheet.id?null:sheet.id)}>{expanded===sheet.id?'Collapse':'Details'}</Button></Table.Td><Table.Td><Badge color={statusColor[sheet.status]??'gray'}>{sheet.status.toUpperCase()}</Badge></Table.Td><Table.Td><Group gap="xs">{sheet.status==='submitted'&&<><Button size="xs" onClick={()=>act(sheet.id,'approve')}>Approve</Button><Button size="xs" color="red" variant="light" onClick={()=>{setRejectSheet(sheet.id);setReason('');}}>Reject</Button></>}{sheet.status==='approved'&&<Button size="xs" variant="default" onClick={()=>act(sheet.id,'revoke')}>Revoke Approval</Button>}{sheet.status==='rejected'&&<Button size="xs" variant="default" onClick={()=>act(sheet.id,'undo_rejection')}>Undo Rejection</Button>}</Group></Table.Td></Table.Tr>{expanded===sheet.id&&<Table.Tr key={`${sheet.id}-details`}><Table.Td colSpan={7}><Stack><Text fw={600}>Entries</Text><CoordinatorEntryGroups entries={sheet.entries}/><Text fw={600} mt="sm">History Log</Text>{sheet.logs.map(log=><Text key={log.id} size="sm" c="dimmed">{log.action.replaceAll('_',' ')}{log.details?`: ${log.details}`:''} · {formatHistoryTimestamp(log.action_timestamp)}</Text>)}</Stack></Table.Td></Table.Tr>}</Fragment>)}</Table.Tbody></Table></Table.ScrollContainer></Card>}
    <Modal opened={rejectSheet!==null} onClose={()=>setRejectSheet(null)} title="Reject Timesheet"><Stack><Textarea label="Rejection reason" value={reason} onChange={e=>setReason(e.currentTarget.value)} required/><Group justify="flex-end"><Button variant="default" onClick={()=>setRejectSheet(null)}>Cancel</Button><Button color="red" disabled={!reason.trim()} onClick={()=>rejectSheet&&act(rejectSheet,'reject',reason)}>Reject Timesheet</Button></Group></Stack></Modal>
  </Stack>;
}
