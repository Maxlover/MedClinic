import type { Metadata } from 'next';
import './globals.css';
import { Providers } from './providers';

const clinicName = process.env.NEXT_PUBLIC_CLINIC_NAME?.trim() || 'SIMSS MD CLINIC';

export const metadata: Metadata = {
  title: clinicName,
  description: `Welcome to ${clinicName}. Thoughtful care, close to home.`,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
