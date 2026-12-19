import { createFileRoute, redirect } from '@tanstack/react-router';
import { getToken } from '../lib/session';

export const Route = createFileRoute('/')({
  beforeLoad: () => {
    throw redirect({ to: getToken() ? '/overview' : '/signin' });
  },
});
