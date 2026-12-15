"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Alert, Center, Loader, Stack, Text, Title } from "@mantine/core";
import { DashboardLayout } from "@/components/common/DashboardLayout";
import { ProtectedRoute } from "@/components/common/ProtectedRoute";
import { useAuth } from "@/contexts/AuthContext";
import { CourseInstanceRole, UserRole } from "@/types/user.types";

export default function FttLandingPage() {
  const { user, selectedCourseAssignment } = useAuth();
  const router = useRouter();
  const isStaff = user?.role === UserRole.STAFF;
  const hasSelectedAssignment = isStaff && selectedCourseAssignment !== null;

  useEffect(() => {
    if (!hasSelectedAssignment || !selectedCourseAssignment) return;

    const firstPage = selectedCourseAssignment.course_role === CourseInstanceRole.COURSE_COORDINATOR
      ? "/ftt/classes"
      : "/ftt/tasks";
    router.replace(firstPage);
  }, [hasSelectedAssignment, selectedCourseAssignment, router]);

  return (
    <ProtectedRoute requiredRole={UserRole.STAFF}>
      <DashboardLayout>
        <Stack maw={900} mx="auto" p="lg" gap="lg">
          <div>
            <Title order={2}>Faculty TA Tool</Title>
            {/* <Text c="dimmed" mt="xs">
              Choose an FTT area for one of your assigned course offerings.
            </Text> */}
          </div>

          {!hasSelectedAssignment ? (
            <Alert color="yellow" title="No course roles assigned">
              Your account has the global Staff role but no active course-role assignment.
              FTT features are unavailable until an administrator assigns you to a course
              instance. Contact an administrator to be assigned a course role. You can continue using the other Akela pages from the navigation bar.
            </Alert>
          ) : (
            <Center><Loader size="sm" aria-label="Opening FTT" /></Center>
          )}
        </Stack>
      </DashboardLayout>
    </ProtectedRoute>
  );
}
