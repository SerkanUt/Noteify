import "./pages.css";

export default function Shell({ children, aside }) {
  return (
    <div className="shell">
      <header className="shell__header">
        <a className="shell__logo" href="#">🎼 Noteify</a>
        {aside}
      </header>
      <main className="shell__main">{children}</main>
    </div>
  );
}
