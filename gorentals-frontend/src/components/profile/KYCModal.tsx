'use client';

import { useState } from 'react';
import { X, Shield, CheckCircle, Upload, Loader2, CreditCard, User, FileText } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { submitKYC } from '@/services/user';
import { uploadFile } from '@/services/storage';
import { useAuth } from '@/hooks/useAuth';
import { toast } from 'react-hot-toast';

interface KYCModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export default function KYCModal({ isOpen, onClose, onSuccess }: KYCModalProps) {
  const { updateUser, user } = useAuth();
  const [docType, setDocType] = useState<'aadhaar' | 'pan' | 'passport'>('aadhaar');
  const [idNumber, setIdNumber] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [step, setStep] = useState(1);
  const [file, setFile] = useState<File | null>(null);

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setFile(e.target.files[0]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!idNumber.trim()) {
      toast.error('Please enter your ID number.');
      return;
    }
    if (!file) {
      toast.error('Please upload an ID document.');
      return;
    }

    setIsSubmitting(true);
    try {
      const fileName = `${docType}-${Date.now()}-${file.name}`;
      const documentUrl = await uploadFile(file, 'kyc-documents', fileName, { type: 'kyc' });

      const profile = await submitKYC({
        documentType: docType.toUpperCase(),
        idNumber: idNumber,
        documentUrl: documentUrl,
      });
      if (user) {
        updateUser({
          ...user,
          kycStatus: profile.kycStatus,
          isVerified: profile.kycStatus === 'APPROVED',
        });
      }
      setStep(2);
      toast.success('KYC documents submitted successfully!');
      if (onSuccess) onSuccess();
    } catch (err: unknown) {
      const _err = err as { response?: { data?: { message?: string } } };
      toast.error(_err.response?.data?.message || 'Failed to submit KYC. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-md">
      <div className="bg-surface-lowest dark:bg-surface-lowest w-full max-w-lg rounded-3xl shadow-2xl relative overflow-hidden border border-border-subtle dark:border-border-subtle/50">
        {step === 1 ? (
          <div className="p-8">
            <button 
              onClick={onClose}
              className="absolute top-6 right-6 p-2 rounded-full hover:bg-surface-subtle dark:hover:bg-surface-subtle transition-colors"
            >
              <X className="w-5 h-5 text-text-secondary dark:text-text-secondary" />
            </button>

            <div className="flex items-center gap-3 mb-6">
              <div className="w-10 h-10 bg-status-success-bg dark:bg-emerald-950/30 rounded-xl flex items-center justify-center">
                <Shield className="w-5 h-5 text-status-success-text dark:text-emerald-400" />
              </div>
              <h2 className="text-2xl font-display font-black text-text-primary dark:text-text-primary">Trust & Verification</h2>
            </div>

            <p className="text-text-secondary dark:text-text-secondary font-medium mb-8">
              Verify your identity to unlock higher rental limits and premium listings. Your data is encrypted and secure.
            </p>

            <form onSubmit={handleSubmit} className="space-y-6">
              <div className="grid grid-cols-3 gap-3">
                {[
                  { id: 'aadhaar', label: 'Aadhaar', icon: CreditCard },
                  { id: 'pan',     label: 'PAN',     icon: User },
                  { id: 'passport', label: 'Passport', icon: FileText },
                ].map((doc) => (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => setDocType(doc.id as 'aadhaar' | 'pan' | 'passport')}
                    className={`flex flex-col items-center gap-2 p-4 rounded-2xl border-2 transition-all ${
                      docType === doc.id 
                        ? 'border-brand-primary bg-brand-50/50 dark:bg-brand-950/20 text-brand-primary dark:text-brand-400 dark:border-brand-400' 
                        : 'border-border-subtle bg-surface-base dark:bg-surface-base text-text-tertiary hover:border-border-strong dark:border-border-subtle/50 dark:hover:border-border-default'
                    }`}
                  >
                    <doc.icon className={`w-6 h-6 ${docType === doc.id ? 'text-brand-primary dark:text-brand-400' : 'text-text-tertiary'}`} />
                    <span className={`text-[10px] font-bold uppercase tracking-wider ${
                      docType === doc.id ? 'text-brand-primary dark:text-brand-400' : 'text-text-tertiary'
                    }`}>
                      {doc.label}
                    </span>
                  </button>
                ))}
              </div>

              <div className="space-y-2">
                <label className="text-sm font-black text-text-primary dark:text-text-primary uppercase tracking-wider ml-1">
                  {docType.charAt(0).toUpperCase() + docType.slice(1)} Number
                </label>
                <Input
                  required
                  placeholder={`Enter 12-digit number`}
                  value={idNumber}
                  onChange={(e) => setIdNumber(e.target.value)}
                  className="rounded-2xl bg-surface-lowest dark:bg-surface-lowest border-border-subtle dark:border-border-subtle/50"
                />
              </div>

              <div className="relative p-6 border-2 border-dashed border-border-default dark:border-border-subtle/50 rounded-2xl flex flex-col items-center gap-2 bg-surface-subtle dark:bg-surface-subtle hover:bg-surface-raised dark:hover:bg-surface-raised transition-colors cursor-pointer">
                <input
                  type="file"
                  className="absolute inset-0 opacity-0 cursor-pointer"
                  onChange={handleFileChange}
                  accept=".pdf,image/*"
                />
                <Upload className="w-6 h-6 text-text-muted" />
                <span className="text-sm font-bold text-text-secondary">
                  {file ? file.name : 'Upload ID Document'}
                </span>
                <span className="text-[10px] text-text-muted font-medium">(PDF, Jpg or Png up to 5MB)</span>
              </div>

              <Button 
                type="submit" 
                variant="gradient"
                disabled={isSubmitting}
                className="w-full py-4 rounded-full font-bold shadow-md hover:shadow-lg transition-all"
              >
                {isSubmitting ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  'Submit for Verification'
                )}
              </Button>
            </form>
          </div>
        ) : (
          <div className="p-12 text-center">
            <div className="w-20 h-20 bg-status-success-bg dark:bg-emerald-950/30 rounded-[2rem] flex items-center justify-center mx-auto mb-6 shadow-sm shadow-emerald-500/20">
              <CheckCircle className="w-10 h-10 text-status-success-text dark:text-emerald-400" />
            </div>
            <h2 className="text-3xl font-display font-black text-text-primary dark:text-text-primary mb-4">Submission Success!</h2>
            <p className="text-text-secondary dark:text-text-secondary font-medium mb-8 leading-relaxed">
              Your identity documents have been submitted. Our safety team will review them within 24 hours. You&apos;ll be notified via email once approved.
            </p>
            <Button 
              onClick={onClose}
              variant="outline"
              className="w-full border-2 border-text-primary dark:border-text-primary text-text-primary dark:text-text-primary hover:bg-text-primary hover:text-surface-lowest dark:hover:bg-text-primary dark:hover:text-surface-lowest py-4 rounded-2xl font-black uppercase tracking-widest transition-all"
            >
              Back to Profile
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
