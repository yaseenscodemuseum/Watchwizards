import Link from 'next/link';

export default function Home() {
  return (
    <main className="home">
      <h1 className="glow">WatchWizards</h1>
      <p className="subtitle">Summon the perfect movie for you</p>
      <Link href="/selection" className="button">Begin Your Magical Journey</Link>
    </main>
  );
}
