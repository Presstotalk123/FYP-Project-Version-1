'use client';

import { ProtectedRoute } from '@/components/common/ProtectedRoute';
import { DashboardLayout } from '@/components/common/DashboardLayout';
import { QuestForm } from '@/components/quests/QuestForm';
import { UserRole } from '@/types/user.types';

export default function NewQuestPage() {
  return (
    <ProtectedRoute allowedRoles={[UserRole.STAFF, UserRole.ADMIN]}>
      <DashboardLayout>
        <div style={{ maxWidth: 900, margin: '0 auto' }}>
          <div className="card" style={{ padding: 28 }}>
            <h3 style={{ margin: '0 0 20px', fontSize: 20 }}>Create New Quest</h3>
            <QuestForm />
          </div>
        </div>
      </DashboardLayout>
    </ProtectedRoute>
  );
}
