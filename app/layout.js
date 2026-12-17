import './globals.css';

export const metadata = {
  title: 'ServicePulse | Service Operations',
  description: 'Service operations dashboard for reviewing usage and reliability.',
};

export default function RootLayout({ children }) {
  return <html lang="en"><body>{children}</body></html>;
}
