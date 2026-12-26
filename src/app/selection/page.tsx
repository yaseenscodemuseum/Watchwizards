import Link from 'next/link';
import { Header } from '@/components/Header.tsx';

export default function SelectionPage() {
  return (
    <>
      <Header />
      <main className="home">
        <h1 className="heading">Choose Your Magical Journey</h1>
        <div className="choices">
          <Link href="/solo" className="button">Solo movie night</Link>
          <Link href="/group" className="button">Group movie night</Link>
        </div>
      </main>
    </>
  );
}
