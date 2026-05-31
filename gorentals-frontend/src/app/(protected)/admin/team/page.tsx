'use client';

import React, { useState, useTransition } from 'react';
import { inviteTeamMemberAction } from '@/app/actions/team';
import { UserPlus, ShieldAlert, CheckCircle, RefreshCw } from 'lucide-react';

export default function AdminTeamConsolePage() {
  const [isPending, startTransition] = useTransition();
  const [email, setEmail] = useState<string>('');
  const [role, setRole] = useState<'ADMIN' | 'SUPER_ADMIN'>('ADMIN');
  
  const [feedback, setFeedback] = useState<{ status: 'SUCCESS' | 'ERROR' | null; message: string }>({
    status: null,
    message: ''
  });

  const handleInviteSubmission = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback({ status: null, message: '' });

    startTransition(async () => {
      const response = await inviteTeamMemberAction({ email, role });
      
      if (!response.success) {
        setFeedback({
          status: 'ERROR',
          message: response.error || 'Failed to complete team onboarding request sequence.'
        });
        return;
      }

      setFeedback({
        status: 'SUCCESS',
        message: `Onboarding invitation link successfully dispatched to ${email.trim().toLowerCase()}.`
      });
      setEmail('');
    });
  };

  return (
    <div className="min-h-screen bg-[var(--surface-base)] text-[var(--text-primary)] p-6 md:p-12">
      <div className="max-w-3xl mx-auto space-y-8">
        
        {/* Header Branding Panel Block */}
        <div>
          <h1 className="text-3xl font-black tracking-tight">Team Authority Control Center</h1>
          <p className="text-xs font-semibold text-[var(--text-tertiary)] mt-1">
            Provision secure role-gated access clearances and track accountability parameters across system operators.
          </p>
        </div>

        {/* Operational Feedback Announcement Alert Lanes */}
        {feedback.status === 'SUCCESS' && (
          <div className="flex items-start space-x-3 rounded-2xl border border-status-success-border/30 bg-emerald-500/10 p-4 text-emerald-400">
            <CheckCircle className="h-5 w-5 shrink-0 mt-0.5" />
            <p className="text-xs font-bold leading-relaxed">{feedback.message}</p>
          </div>
        )}

        {feedback.status === 'ERROR' && (
          <div className="flex items-start space-x-3 rounded-2xl border border-status-error-border/30 bg-rose-500/10 p-4 text-rose-400">
            <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5" />
            <p className="text-xs font-bold leading-relaxed">{feedback.message}</p>
          </div>
        )}

        {/* Master Invitation Provisioning Card Form Layout */}
        <div className="bg-[var(--surface-lowest)] rounded-[2.5rem] border border-[var(--border-subtle)] p-6 md:p-10 shadow-xl">
          <form onSubmit={handleInviteSubmission} className="space-y-6">
            <h2 className="text-lg font-black tracking-tight flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-indigo-400" />
              <span>Issue Administrative Access Mandate</span>
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              
              {/* Destination Input Data Node */}
              <div className="md:col-span-2 flex flex-col space-y-2">
                <label htmlFor="email" className="text-xs font-black uppercase tracking-wider text-[var(--text-secondary)]">
                  Teammate Email Address
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  disabled={isPending}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="operator@gorentls.com"
                  className="h-11 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] px-4 text-sm font-semibold text-[var(--text-primary)] placeholder-[var(--text-tertiary)] transition-all focus:border-indigo-500 focus:bg-[var(--surface-lowest)] focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              {/* Role Selection Dropdown Menu Param Node */}
              <div className="flex flex-col space-y-2">
                <label htmlFor="role" className="text-xs font-black uppercase tracking-wider text-[var(--text-secondary)]">
                  Authority Clearance Level
                </label>
                <select
                  id="role"
                  disabled={isPending}
                  value={role}
                  onChange={(e) => setRole(e.target.value as 'ADMIN' | 'SUPER_ADMIN')}
                  className="h-11 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] px-3 text-sm font-bold text-[var(--text-primary)] transition-all focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                >
                  <option value="ADMIN">ADMIN (Operator)</option>
                  <option value="SUPER_ADMIN">SUPER ADMIN (Owner)</option>
                </select>
              </div>

            </div>

            {/* Action Trigger Node: Hardened to WCAG target parameters */}
            <div className="pt-4 border-t border-[var(--border-subtle)] flex justify-end">
              <button
                type="submit"
                disabled={isPending}
                className="min-h-[44px] min-w-[180px] rounded-full bg-indigo-600 px-6 py-2.5 text-xs font-black uppercase tracking-widest text-white shadow-lg shadow-indigo-500/20 transition-all hover:bg-indigo-500 active:bg-indigo-700 disabled:opacity-40 flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface-lowest)]"
              >
                {isPending ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Provisioning...</span>
                  </>
                ) : (
                  <span>Dispatch Access Invite</span>
                )}
              </button>
            </div>

          </form>
        </div>

      </div>
    </div>
  );
}
