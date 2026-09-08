// src/app/(protected)/admin/components/OwnersTab.tsx
'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { adminService, type AdminUser } from '@/services/admin';
import { useDebounce } from '@/hooks/useDebounce';
import { StatusBadge, Pagination, ActionBtn, Th, Td, SearchBar, Loader, TableWrap } from './shared';
import { supabase } from '@/lib/supabase';

export default function OwnersTab() {
  const [owners, setOwners] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 350);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await adminService.getOwners(page, 20, debouncedSearch);
      setOwners(d.content);
      setTotalPages(d.totalPages);
    } catch (e) { 
      console.error(e); 
    } finally { 
      setLoading(false); 
    }
  }, [page, debouncedSearch]);

  const act = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    try {
      await fn();
      await load();
    } catch (e: any) {
      console.error(e);
      const errMsg = e.response?.data?.message || e.message || "An unexpected error occurred.";
      alert("Action Failed: " + errMsg);
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => { setPage(0); }, [debouncedSearch]);
  useEffect(() => { load(); }, [load]);

  // PERF-01: Store load in a ref to decouple realtime subscription from search state
  const loadRef = React.useRef(load);
  useEffect(() => { loadRef.current = load; }, [load]);

  useEffect(() => {
    const channel = supabase
      .channel('realtime:owners_tab')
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

  return (
    <div className="space-y-3">
      <SearchBar value={search} onChange={setSearch} placeholder="Search owners by name, email or phone…" />
      {loading ? <Loader label="owners" /> : (
        <>
          <TableWrap>
            <thead className="bg-[#251913]/[0.04]">
              <tr>
                <Th>Name</Th>
                <Th>Email</Th>
                <Th>Phone</Th>
                <Th>Status</Th>
                <Th>Verified</Th>
                <Th>Joined</Th>
                <Th>Actions</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#251913]/5">
              {owners.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-[#8c7164]">
                    {search ? `No owners match "${search}"` : 'No owners found.'}
                  </td>
                </tr>
              )}
              {owners.map(o => (
                <tr key={o.id} className="hover:bg-[#251913]/[0.02] transition-colors">
                  <Td><span className="font-semibold text-[#251913]">{o.fullName}</span></Td>
                  <Td><span className="text-[#8c7164] text-xs">{o.email}</span></Td>
                  <Td><span className="text-[#8c7164]">{o.phone || '—'}</span></Td>
                  <Td><StatusBadge status={o.isActive ? 'ACTIVE' : 'SUSPENDED'} /></Td>
                  <Td>
                    {o.isVerified
                      ? <CheckCircle2 size={16} className="text-emerald-500" />
                      : <XCircle size={16} className="text-amber-500" />}
                  </Td>
                  <Td><span className="text-[#8c7164] text-xs">{o.createdAt ? new Date(o.createdAt).toLocaleDateString('en-IN') : '—'}</span></Td>
                  <Td>
                    <div className="flex gap-1.5 flex-wrap">
                      {!o.isVerified && (
                        <ActionBtn label="Verify Owner" variant="success"
                          disabled={busy === o.id}
                          onClick={() => act(o.id, () => adminService.verifyOwner(o.id))} />
                      )}
                      {o.isActive && (
                        <ActionBtn label="Suspend" variant="danger"
                          disabled={busy === o.id}
                          onClick={() => act(o.id, () => adminService.suspendUser(o.id))} />
                      )}
                      {!o.isActive && (
                        <ActionBtn label="Restore" variant="success"
                          disabled={busy === o.id}
                          onClick={() => act(o.id, () => adminService.unsuspendUser(o.id))} />
                      )}
                      <ActionBtn label="Delete" variant="danger"
                        disabled={busy === o.id}
                        onClick={() => {
                          if (window.confirm(`Are you sure you want to permanently delete/anonymize the owner "${o.fullName}"? This action cannot be undone.`)) {
                            act(o.id, () => adminService.deleteUser(o.id));
                          }
                        }} />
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
    </div>
  );
}
