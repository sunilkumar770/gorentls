// src/app/(protected)/admin/components/AuditLogTab.tsx
'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { adminService, type AuditLog } from '@/services/admin';
import { Pagination, Th, Td, Loader, TableWrap } from './shared';
import { supabase } from '@/lib/supabase';

const actionColour = (action: string): string => {
  const a = action.toUpperCase();
  if (a.includes('SUSPEND') || a.includes('REJECT') || a.includes('DELETE') || a.includes('BLOCK') || a.includes('FAIL')) return 'bg-red-100 text-red-700 border border-red-200';
  if (a.includes('VERIFY') || a.includes('APPROVE') || a.includes('UNSUSPEND') || a.includes('REINSTATE') || a.includes('SUCCESS') || a.includes('RELEASE')) return 'bg-emerald-100 text-emerald-700 border border-emerald-200';
  return 'bg-blue-100 text-blue-700 border border-blue-200';
};

export default function AuditLogTab() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await adminService.getAuditLog(page);
      setLogs(d.content);
      setTotalPages(d.totalPages);
    } catch (e) { 
      console.error(e); 
    } finally { 
      setLoading(false); 
    }
  }, [page]);

  useEffect(() => { load(); }, [load]);

  const loadRef = React.useRef(load);
  useEffect(() => { loadRef.current = load; }, [load]);

  useEffect(() => {
    const channel = supabase
      .channel('realtime:audit_log_tab')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'admin_audit_logs' },
        () => { loadRef.current(); }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const fmt = (d: string) =>
    d ? new Date(d).toLocaleString('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    }) : '—';

  if (loading) return <Loader label="audit log" />;

  return (
    <div>
      <TableWrap>
        <thead className="bg-[#251913]/[0.04]">
          <tr>
            <Th>Time</Th>
            <Th>Admin</Th>
            <Th>Action</Th>
            <Th>Entity</Th>
            <Th>Description</Th>
            <Th>IP</Th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#251913]/5">
          {logs.length === 0 && (
            <tr>
              <td colSpan={6} className="px-4 py-12 text-center text-[#8c7164]">
                No audit entries yet. Actions like Verify, Suspend, Approve will appear here.
              </td>
            </tr>
          )}
          {logs.map(l => (
            <tr key={l.id} className="hover:bg-[#251913]/[0.02] transition-colors">
              <Td><span className="text-[#8c7164] text-xs whitespace-nowrap">{fmt(l.createdAt)}</span></Td>
              <Td><span className="text-xs font-medium text-[#251913]">{l.adminEmail}</span></Td>
              <Td>
                <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${actionColour(l.action)}`}>
                  {l.action}
                </span>
              </Td>
              <Td>
                <span className="text-xs text-[#8c7164]">{l.entityType}</span>
                {l.entityId && (
                  <span className="block text-xs text-[#8c7164]/60 font-mono truncate max-w-[100px]">
                    {l.entityId.slice(0, 8)}…
                  </span>
                )}
              </Td>
              <Td><span className="text-xs text-[#251913]">{l.description}</span></Td>
              <Td><span className="text-xs text-[#8c7164] font-mono">{l.ipAddress || '—'}</span></Td>
            </tr>
          ))}
        </tbody>
      </TableWrap>
      <Pagination page={page} totalPages={totalPages}
        onPrev={() => setPage(p => p - 1)} onNext={() => setPage(p => p + 1)} />
    </div>
  );
}
