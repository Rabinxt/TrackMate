import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import { createQueryClient } from '@/app/queryClient';
import { router } from '@/app/router';
import { initTheme } from '@/app/theme';
import { FeedbackProvider } from '@/components/ui/feedback';
import { MotionProvider } from '@/components/ui/motion';
// Self-hosted fonts (no third-party requests): body and display.
import '@fontsource-variable/atkinson-hyperlegible-next';
import '@fontsource-variable/overpass';
import '@/styles/index.css';

initTheme();

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('#root element missing');

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={createQueryClient()}>
      <MotionProvider>
        <FeedbackProvider>
          <RouterProvider router={router} />
        </FeedbackProvider>
      </MotionProvider>
    </QueryClientProvider>
  </StrictMode>,
);
