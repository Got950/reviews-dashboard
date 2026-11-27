import { redirect } from 'next/navigation';

/** Legacy manager dashboard route — redirected to Azzurro Overview. */
export default function DashboardRedirect() {
  redirect('/overview');
}
