import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { UIProvider } from '../state/UIContext.jsx';
import { AuthProvider } from '../state/AuthContext.jsx';
import { LandingPage } from '../pages/LandingPage.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Badge } from '../components/ui/Badge.jsx';

vi.mock('../services/api.js', () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  },
  performTokenRefresh: vi.fn(() => Promise.reject(new Error('No session'))),
  setAccessToken: vi.fn(),
  setCsrfToken: vi.fn(),
  setOnSessionExpired: vi.fn(),
}));

describe('UI primitives & LandingPage', () => {
  it('renders Button loading state as disabled', () => {
    render(<Button loading>Save</Button>);
    const btn = screen.getByRole('button', { name: /save/i });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute('aria-busy', 'true');
  });

  it('renders Badge label cleanly', () => {
    render(<Badge tone="danger" dot>Overdue</Badge>);
    expect(screen.getByText('Overdue')).toBeInTheDocument();
  });

  it('renders LandingPage with primary CTA and workspace board preview', async () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <UIProvider>
          <AuthProvider>
            <MemoryRouter>
              <LandingPage />
            </MemoryRouter>
          </AuthProvider>
        </UIProvider>
      </QueryClientProvider>
    );

    expect(
      screen.getByRole('heading', { name: /focused project coordination/i })
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /create workspace/i })).toBeInTheDocument();
    expect(screen.getByText('E-commerce Platform Redesign', { exact: false })).toBeInTheDocument();
  });
});
