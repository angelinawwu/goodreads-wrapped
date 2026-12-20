import { redirect } from 'next/navigation';

// The upload page is the home page now; old links to /make still land there
export default function Make() {
  redirect('/');
}
