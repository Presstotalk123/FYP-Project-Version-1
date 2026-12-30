"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { homeHeaderOwner, MARKETING_PATHS } from "@/components/nav/home-header-owner";
import { useEffect, useRef, useState } from "react";
import { useQuery } from '@tanstack/react-query';
import { competitionService } from '@/services/competition.service';
import { queryKeys } from '@/services/query-keys';
import { useMyStars } from "@/hooks/use-my-stars";
import { useRaStatus } from "@/hooks/use-ra-status";
import { CourseInstanceRole, UserRole } from "@/types/user.types";
import { Select } from "@mantine/core";

export function HeaderNav() {
  const pathname = usePathname();
  const router = useRouter();
  const {
    user,
    logout,
    loading,
    isAuthenticated,
    isStaff,
    isAdmin,
    selectedCourseAssignment,
    setSelectedCourseAssignment,
  } = useAuth();
  
  const [pillStyle, setPillStyle] = useState({ width: 0, left: 0, opacity: 0 });
  const segmentedRef = useRef<HTMLDivElement>(null);

  const isStaffMember = isStaff || isAdmin;
  
  const competitionCapability = useQuery({
    queryKey: queryKeys.competitionCapabilities(user?.id ?? 0),
    queryFn: competitionService.capabilities,
    enabled: isAuthenticated,
    staleTime: 60000,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
  });

  const courseInstanceRoleLabels: Record<CourseInstanceRole, string> = {
    [CourseInstanceRole.COURSE_COORDINATOR]: "Course Coordinator",
    [CourseInstanceRole.TUTOR]: "Tutor",
    [CourseInstanceRole.TA]: "Teaching Assistant",
    [CourseInstanceRole.LAB_TECH]: "Lab Tech",
  };

  const staffLinks = [
    { label: "Dashboard", href: "/admin", exact: true },
    { label: "Problems", href: "/admin/problems" },
    { label: "Quests", href: "/admin/quests" },
    { label: "Labs", href: "/admin/labs" },
    { label: "Competition", href: "/admin/competitions" },
    { label: "Assessments", href: "/admin/assessments" },
    // Per-student platform-time usage. Staff + admin (both can view).
    { label: "Usage", href: "/admin/usage" },
    { label: "Chatbot Management", href: "/admin/chatbot-management" },
    // Staff + admin (deliberately outside the isAdmin gate below): the
    // /admin/settings prompt editor is editable by both roles.
    { label: "Settings", href: "/admin/settings" },
  ];

  if (user?.role === UserRole.STAFF) {
    staffLinks.push({ label: "FTT", href: "/ftt" });
  }

  if (isAdmin) {
    staffLinks.push({ label: "Admin", href: "/admin/users" });
  }

  // Pushed after the admin-only Users link so Leaderboard is always the last tab.
  staffLinks.push({ label: "Attendance", href: "/admin/attendance" });
  staffLinks.push({ label: "Leaderboard", href: "/admin/leaderboard" });

  const studentLinks = [
    { label: "Course Info", href: "/student/course" },
    { label: "Questions", href: "/student", exact: true },
    { label: "SQL Labs", href: "/student/labs" },
    { label: "Quests", href: "/student/quests" },
    ...(competitionCapability.data?.enabled ? [{ label: "Competition", href: "/student/competitions" }] : []),
    { label: "Assessments", href: "/student/assessments" },
    { label: "My Learning", href: "/student/analytics" },
    { label: "Report", href: "/student/report" },
    { label: "Attendance", href: "/student/attendance" },
    { label: "Leaderboard", href: "/student/leaderboard" },
  ];
  // Stars: a student-only ⭐ count beside the email, refreshed on page changes.
  const { balance: stars } = useMyStars(isAuthenticated && !isStaffMember, pathname);
  const unauthLinks = [
    { label: "Home", href: "/", exact: true },
    { label: "SQL", href: "/login" },
    { label: "ER Diagram", href: "/login" },
  ];

  const currentLinks = isStaffMember 
    ? staffLinks 
    : isAuthenticated && user?.role !== UserRole.STAFF
      ? studentLinks 
      : user?.role === UserRole.STAFF
        ? []
        : unauthLinks;

  useEffect(() => {
    if (segmentedRef.current) {
      // Find the active link inside the segmented control
      const activeEl = segmentedRef.current.querySelector('.active-seg') as HTMLElement;
      if (activeEl) {
        const containerRect = segmentedRef.current.getBoundingClientRect();
        const activeRect = activeEl.getBoundingClientRect();
        setPillStyle({
          width: activeRect.width,
          left: activeRect.left - containerRect.left,
          opacity: 1
        });
      } else {
        setPillStyle(prev => ({ ...prev, opacity: 0 }));
      }
    }
  }, [pathname, isStaffMember, isAuthenticated, competitionCapability.data?.enabled ]); // canAccessFtt]);

  // Hidden on the login page so nav buttons don't appear there.
  //
  // On the home page this header IS the logged-in header: a known user gets the
  // same brand / role nav / account controls they see everywhere else, and the
  // page's own marketing header stands down. A visitor gets the marketing one
  // instead, so this returns null for them. See home-header-owner.
  if (pathname === "/login") return null;
  if (MARKETING_PATHS.includes(pathname) && homeHeaderOwner(loading, isAuthenticated) !== "app") {
    return null;
  }
  // Hidden while a student is inside an assessment (overview + item workspaces)
  // so the timed, focused-taking experience isn't sharing screen space or nav
  // affordances with the rest of the app. The assessments list page keeps it.
  if (/^\/student\/assessments\/[^/]+/.test(pathname)) return null;

  const handleLogout = () => {
    logout();
    router.push("/login");
  };

  const isAdminArea = isAdmin && (
    pathname.startsWith("/admin/users") ||
    pathname.startsWith("/admin/courses") ||
    pathname.startsWith("/admin/course-roles-management")
  );
  const isFttArea = pathname.startsWith("/ftt");

  return (
    <>
    <header className="topbar">
      <Link href="/" className="brand">
        <span className="brand-mark" aria-hidden="true" />
        <span>Akela</span>
      </Link>

      <nav className="app-nav" aria-label="Main navigation">
        <div className="segmented-control" ref={segmentedRef}>
          <div className="segmented-pill" style={{
            width: `${pillStyle.width}px`,
            transform: `translateX(${pillStyle.left}px)`,
            opacity: pillStyle.opacity
          }} />
          {currentLinks.map((link) => {
            const isActive = link.label === "FTT"
              ? pathname.startsWith("/ftt")
              : link.exact
              ? pathname === link.href
              : pathname === link.href || pathname.startsWith(link.href + "/");
            return (
              <Link
                key={link.label}
                href={link.href}
                className={`seg-item ${isActive ? "active-seg" : ""}`}
                aria-current={isActive ? "page" : undefined}
              >
                {link.label}
              </Link>
            );
          })}
        </div>
      </nav>

      <div className="user-tools">
        {isAuthenticated ? (
          <>
            {!isStaffMember && stars !== null && (
              <Link href="/student/stars" title="Your stars" style={{ fontWeight: 600 }}>
                ⭐ {stars}
              </Link>
            )}
            <span className="pii">{user?.email}</span>
            {user?.role === UserRole.STAFF && (user.course_assignments.length > 0 ? (
              <Select
                aria-label="Select active course role"
                data={user.course_assignments.map((assignment) => ({
                  value: String(assignment.id),
                  label: `${assignment.course_code} · ${assignment.academic_year} · ${assignment.semester} — ${courseInstanceRoleLabels[assignment.course_role]}`,
                }))}
                value={selectedCourseAssignment ? String(selectedCourseAssignment.id) : null}
                onChange={(value) => setSelectedCourseAssignment(value ? Number(value) : null)}
                size="xs"
                w={220}
                searchable
                allowDeselect={false}
                styles={{
                  input: { minHeight: 34, backgroundColor: "rgba(255, 255, 255, 0.12)" },
                }}
              />
            ) : (
              <span style={{ fontSize: 12, opacity: 0.8 }}>Staff — no course roles assigned</span>
            ))}
            <button
              className="btn btn-ghost"
              onClick={handleLogout}
              style={{ minHeight: 36, padding: "0 12px", fontSize: 13 }}
            >
              Logout
            </button>
          </>
        ) : (
          <Link href="/login" className="active-link" style={{ fontWeight: 600 }}>
            Login
          </Link>
        )}
      </div>
    </header>
    {isAdminArea && (
      <nav className="admin-subnav" aria-label="Admin management">
        <Link href="/admin/users" className={pathname.startsWith("/admin/users") ? "active" : ""} aria-current={pathname.startsWith("/admin/users") ? "page" : undefined}>User Management</Link>
        <Link href="/admin/courses" className={pathname.startsWith("/admin/courses") ? "active" : ""} aria-current={pathname.startsWith("/admin/courses") ? "page" : undefined}>Course Management</Link>
      </nav>
    )}
    {isFttArea && selectedCourseAssignment && (
      <nav className="ftt-subnav" aria-label="FTT management">
        {selectedCourseAssignment?.course_role === CourseInstanceRole.COURSE_COORDINATOR && <Link href="/ftt/classes" className={pathname.startsWith("/ftt/classes") ? "active" : ""} aria-current={pathname.startsWith("/ftt/classes") ? "page" : undefined}>Class Management</Link>}
        <Link href="/ftt/tasks" className={pathname.startsWith("/ftt/tasks") ? "active" : ""} aria-current={pathname.startsWith("/ftt/tasks") ? "page" : undefined}>Task Management</Link>
        <Link href="/ftt/tickets" className={pathname.startsWith("/ftt/tickets") ? "active" : ""} aria-current={pathname.startsWith("/ftt/tickets") ? "page" : undefined}>Ticket Management</Link>
        <Link href="/ftt/timesheets" className={pathname.startsWith("/ftt/timesheets") ? "active" : ""} aria-current={pathname.startsWith("/ftt/timesheets") ? "page" : undefined}>Timesheet Management</Link>
        {[CourseInstanceRole.TUTOR, CourseInstanceRole.TA, CourseInstanceRole.LAB_TECH].includes(selectedCourseAssignment?.course_role as CourseInstanceRole) && <Link href="/ftt/assignments" className={pathname.startsWith("/ftt/assignments") ? "active" : ""} aria-current={pathname.startsWith("/ftt/assignments") ? "page" : undefined}>Class Assignment</Link>}
      </nav>
    )}
    </>
  );
}
