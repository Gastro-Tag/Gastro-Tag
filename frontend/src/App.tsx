import { RouterProvider } from 'react-router/dom';
import { router }         from './router';
import { ErrorBoundary } from '@/components/errors/ErrorBoundary';
import { ToastProvider }  from '@/components/ui/Toast';

// Trocar de tela limpa os avisos de erro da tela anterior.
function subscribeNavigation(onChange: () => void) {
  let last = router.state.location.pathname;
  return router.subscribe((state) => {
    if (state.location.pathname !== last) { last = state.location.pathname; onChange(); }
  });
}

export default function App() {
  return (
    <ErrorBoundary area="global">
      <ToastProvider subscribeNavigation={subscribeNavigation}>
        <RouterProvider router={router} />
      </ToastProvider>
    </ErrorBoundary>
  );
}
