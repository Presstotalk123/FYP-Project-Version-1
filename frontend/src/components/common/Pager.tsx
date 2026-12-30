'use client';

import { useState } from 'react';
import { Group, Pagination, Select, Text } from '@mantine/core';

const PAGE_SIZES = [10, 25, 50];

export interface PagedRows<T> {
  visible: T[];
  /** Index in the full list of the first visible row. */
  start: number;
  total: number;
  page: number;
  totalPages: number;
  pageSize: number;
  setPage: (page: number) => void;
  setPageSize: (size: number) => void;
  /** Page to the row at this index in the full list. */
  goToRow: (index: number) => void;
}

/**
 * Client-side paging over an already-loaded list (e.g. ranks computed by the server
 * stay correct on every page). Returns to page 1 whenever `resetKey` changes, e.g.
 * a different lab or class group, so the viewer never lands on an empty page.
 */
export function usePagedRows<T>(rows: T[], resetKey: string): PagedRows<T> {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSizeState] = useState(PAGE_SIZES[0]);
  const [lastKey, setLastKey] = useState(resetKey);
  if (lastKey !== resetKey) {
    setLastKey(resetKey);
    setPage(1);
  }

  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, totalPages);
  const start = (current - 1) * pageSize;
  return {
    visible: rows.slice(start, start + pageSize),
    start,
    total: rows.length,
    page: current,
    totalPages,
    pageSize,
    setPage,
    setPageSize: (size) => {
      setPageSizeState(size);
      setPage(1);
    },
    goToRow: (index) => setPage(Math.floor(index / pageSize) + 1),
  };
}

/**
 * "Showing X–Y of N" (always, so the viewer knows they're seeing everything), plus
 * page buttons and a rows-per-page picker only once the list can't fit on the
 * smallest page — a lone "1" button and a picker that changes nothing are just noise.
 */
export function Pager<T>({ paged }: { paged: PagedRows<T> }) {
  if (paged.total === 0) return null;
  const needsControls = paged.total > PAGE_SIZES[0];
  return (
    <Group justify="space-between" gap="sm">
      <Text size="sm" c="dimmed">
        Showing {paged.start + 1}–{paged.start + paged.visible.length} of {paged.total}
      </Text>
      {needsControls && (
        <>
          <Pagination total={paged.totalPages} value={paged.page} onChange={paged.setPage} size="sm" />
          <Group gap="xs">
            <Text size="sm" c="dimmed">Rows per page</Text>
            <Select
              data={PAGE_SIZES.map(String)}
              value={String(paged.pageSize)}
              onChange={(v) => v && paged.setPageSize(Number(v))}
              allowDeselect={false}
              size="xs"
              w={80}
            />
          </Group>
        </>
      )}
    </Group>
  );
}
