import type { Metadata } from 'next';
import { Inter, Manrope } from 'next/font/google';
import { Toaster } from 'react-hot-toast';
import { AuthProvider } from '@/context/AuthContext';
import { ChatProvider } from '@/context/ChatContext';
import { getCurrentUser } from '@/lib/auth';
import './globals.css';
import { ThemeProvider } from '@/components/providers/ThemeProvider';
import { PwaRegister } from '@/components/providers/PwaRegister';
import { BottomNav } from '@/components/ui/BottomNav';

const inter   = Inter({ subsets: ['latin'], variable: '--font-inter' });
const manrope = Manrope({ subsets: ['latin'], variable: '--font-manrope' });

export const metadata: Metadata = {
  title: 'GoRentals — Rent Anything, Anywhere',
  description: 'Skip the purchase. Rent high-quality gear, electronics, and tools from verified locals.',
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0f172a" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();

  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${inter.variable} ${manrope.variable} font-sans min-h-screen bg-background text-foreground flex flex-col antialiased`}>
        <ThemeProvider>
          <PwaRegister />
          <AuthProvider initialUser={user}>
            <ChatProvider>
              {children}
              <BottomNav />
              <Toaster
                position="top-center"
                toastOptions={{
                  style: { background: '#1e293b', color: '#f1f5f9', border: '1px solid #334155' },
                  success: { iconTheme: { primary: '#10b981', secondary: '#f1f5f9' } },
                  error:   { iconTheme: { primary: '#ef4444', secondary: '#f1f5f9' } },
                }}
              />
            </ChatProvider>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
