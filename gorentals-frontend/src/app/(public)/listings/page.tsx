import { redirect } from 'next/navigation';

export default function ListingsPageRedirect() {
  redirect('/search');
}
