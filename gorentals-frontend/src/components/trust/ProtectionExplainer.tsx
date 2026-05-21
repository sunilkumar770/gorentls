import { ReactNode } from 'react';

export default function ProtectionExplainer({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="bg-white rounded-2xl p-6 max-w-md w-full">
        <h2 className="text-xl font-bold mb-4">GoRentals Protection</h2>
        <p className="text-sm text-gray-600 mb-6">
          Your rentals are covered by our comprehensive escrow and insurance policy.
        </p>
        <button onClick={onClose} className="w-full py-3 bg-brand-500 text-white font-bold rounded-xl">
          Got it
        </button>
      </div>
    </div>
  );
}
