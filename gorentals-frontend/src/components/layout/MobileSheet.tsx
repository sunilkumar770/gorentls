'use client';
import { ReactNode, useState } from 'react';

export function MobileSheet({ children, title, trigger }: { children: ReactNode; title?: string; trigger: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <div onClick={() => setIsOpen(true)}>
        {trigger}
      </div>

      {isOpen && (
        <div className="fixed inset-0 z-[150] flex flex-col justify-end bg-black/40 backdrop-blur-sm">
          <div className="bg-surface-base rounded-t-3xl p-6 h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-xl font-bold">{title}</h2>
              <button onClick={() => setIsOpen(false)} className="p-2 text-text-secondary">✕</button>
            </div>
            {children}
          </div>
        </div>
      )}
    </>
  );
}
