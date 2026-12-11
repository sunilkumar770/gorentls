// src/app/(protected)/admin/components/UsersTab.tsx
'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { adminService, type AdminUser } from '@/services/admin';
import { useDebounce } from '@/hooks/useDebounce';
import { StatusBadge, Pagination, ActionBtn, Th, Td, SearchBar, Loader, TableWrap } from './shared';
import { supabase } from '@/lib/supabase';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import toast from 'react-hot-toast';

export default function UsersTab() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{ id: string; label: string } | null>(null);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 350);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await adminService.getUsers(page, 20, debouncedSearch);
      setUsers(d.content);
      setTotalPages(d.totalPages);
    } catch (e) { 
      console.error(e); 
    } finally { 
      setLoading(false); 
    }
  }, [page, debouncedSearch]);

  // Reset to page 0 when search changes
  useEffect(() => { setPage(0); }, [debouncedSearch]);
  useEffect(() => { load(); }, [load]);

  // PERF-01: Store load in a ref to decouple realtime subscription from search state
  const loadRef = React.useRef(load);
  useEffect(() => { loadRef.current = load; }, [load]);

  useEffect(() => {
    const channel = supabase
      .channel('realtime:users_tab')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'users' },
        () => { loadRef.current(); }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_profiles' },
        () => { loadRef.current(); }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const act = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    try {
      await fn();
      await load();
    } catch (e: any) {
      console.error(e);
      const errMsg = e.response?.data?.message || e.message || "An unexpected error occurred.";
      toast.error(`Action Failed: ${errMsg}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-3">
      <SearchBar value={search} onChange={setSearch} placeholder="Search by name, email or phone…" />
      {loading ? <Loader label="users" /> : (
        <>
          <TableWrap>
            <thead className="bg-[#251913]/[0.04]">
              <tr>
                <Th>Name</Th>
                <Th>Email</Th>
                <Th>Phone</Th>
                <Th>Type</Th>
                <Th>Status</Th>
                <Th>Verified</Th>
                <Th>Actions</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#251913]/5">
              {users.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-[#8c7164]">
                    {search ? `No users match "${search}"` : 'No users found.'}
                  </td>
                </tr>
              )}
              {users.map(u => (
                <tr key={u.id} className="hover:bg-[#251913]/[0.02] transition-colors">
                  <Td><span className="font-semibold text-[#251913]">{u.fullName}</span></Td>
                  <Td><span className="text-[#8c7164] text-xs">{u.email}</span></Td>
                  <Td><span className="text-[#8c7164]">{u.phone || '—'}</span></Td>
                  <Td><StatusBadge status={u.userType} /></Td>
                  <Td><StatusBadge status={u.isActive ? 'ACTIVE' : 'SUSPENDED'} /></Td>
                  <Td>
                    {u.isVerified
                      ? <CheckCircle2 size={16} className="text-emerald-500" />
                      : <XCircle size={16} className="text-amber-500" />}
                  </Td>
                  <Td>
                    <div className="flex gap-1.5 flex-wrap">
                      {!u.isVerified && u.userType !== 'ADMIN' && (
                        <ActionBtn label="Verify KYC" variant="success"
                          disabled={busy === u.id}
                          onClick={() => act(u.id, () => adminService.verifyUserKYC(u.id))} />
                      )}
                      {u.isActive && u.userType !== 'ADMIN' && (
                        <ActionBtn label="Suspend" variant="danger"
                          disabled={busy === u.id}
                          onClick={() => act(u.id, () => adminService.suspendUser(u.id))} />
                      )}
                      {!u.isActive && u.userType !== 'ADMIN' && (
                        <ActionBtn label="Restore" variant="success"
                          disabled={busy === u.id}
                          onClick={() => act(u.id, () => adminService.unsuspendUser(u.id))} />
                      )}
                      {u.userType !== 'ADMIN' && (
                        <ActionBtn label="Delete" variant="danger"
                          disabled={busy === u.id}
                          onClick={() => setPendingDelete({ id: u.id, label: u.fullName })} />
                      )}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
          <Pagination page={page} totalPages={totalPages}
            onPrev={() => setPage(p => p - 1)} onNext={() => setPage(p => p + 1)} />
        </>
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
        title="Delete user permanently?"
        description={
          pendingDelete
            ? `Are you sure you want to permanently delete/anonymize the user "${pendingDelete.label}"? This action cannot be undone.`
            : ''
        }
        confirmLabel="Delete User"
        variant="destructive"
        loading={Boolean(pendingDelete && busy === pendingDelete.id)}
        onConfirm={async () => {
          if (!pendingDelete) return;
          const target = pendingDelete;
          await act(target.id, () => adminService.deleteUser(target.id));
          setPendingDelete(null);
        }}
      />
    </div>
  );
}
