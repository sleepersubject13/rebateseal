import type { ReactNode } from "react";
const paths = {
  lock: "M6 10h12v11H6zM8 10V7a4 4 0 0 1 8 0v3M12 14v3",
  shield:
    "M12 2 3.5 5v6c0 5 4 9 8.5 11 4.5-2 8.5-6 8.5-11V5L12 2ZM8 12l3 3 5-6",
  check: "M5 12l5 5L19 7",
  arrow: "m9 5 7 7-7 7",
  external: "M6 18 18 6M7 6h11v11",
  file: "M5 3h14v18l-3-2-4 2-4-2-3 2ZM9 8h6M9 12h6",
  info: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 11v5M12 7.5v.3",
  close: "M5 5l14 14M19 5 5 19",
  refresh: "M20 9A8.5 8.5 0 1 0 20 15M20 4v5h-5",
  wallet:
    "M20 9V6H4a1 1 0 0 1 0-2l13-2v4M3 5v15h17v-4M21 10h-6a3 3 0 0 0 0 6h6zM16 13h.5",
  calendar: "M3 5h18v16H3zM7 3v4M17 3v4M3 10h18",
  minus: "M5 12h14",
  copy: "M8 8h12v13H8zM15 5V3H4v12h1",
};
export function Icon({
  name,
  size = 18,
}: {
  name: keyof typeof paths;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Frame({
  live = false,
  children,
}: {
  live?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <a href="#content" className="skip">
        Skip to content
      </a>
      <header>
        <div className="wrap top">
          <a className="brand" href="/" aria-label="RebateSeal home">
            <svg aria-hidden="true" width="33" height="38" viewBox="0 0 32 36">
              <path fill="#99e2c6" d="M0 9 16 0l16 9-16 9z" />
              <path fill="#fff" d="m0 13 16 9 16-9v5l-16 9-16-9z" />
              <path fill="#99e2c6" d="m0 22 16 9 16-9v5l-16 9-16-9z" />
            </svg>
            RebateSeal
          </a>
          <nav aria-label="Main">
            <a href="/" aria-current={live ? undefined : "page"}>
              Explore RebateSeal
            </a>
            <a href="/live/" aria-current={live ? "page" : undefined}>
              Live Testnet
            </a>
          </nav>
          <span className="network">
            <svg
              width="17"
              height="17"
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="#f4c74c"
            >
              <path d="m12 0 7 7-3 3-4-4-4 4-3-3zM0 12l3-3 3 3-3 3zm9 0 3-3 3 3-3 3zm9 0 3-3 3 3-3 3zM5 17l3-3 4 4 4-4 3 3-7 7z" />
            </svg>
            BSC Testnet <span>97</span>
          </span>
        </div>
      </header>
      <main className="wrap" id="content">
        {children}
      </main>
      <footer className="wrap">
        <a href="/deployment.json">Deployment</a>
        <a href="/receipts.json">Receipts</a>
        <a href="/notices.txt">Licenses</a>
        <span>
          RebateSeal <span className="sep">/</span> Testnet prototype
        </span>
        <span>Unaudited · Mock tokens only</span>
      </footer>
    </>
  );
}
export function short(value: string) {
  return value.slice(0, 8) + "…" + value.slice(-6);
}
export function Receipt({ hash }: { hash: string }) {
  return (
    <a
      className="link mono"
      href={"https://testnet.bscscan.com/tx/" + hash}
      title={hash}
      target="_blank"
      rel="noreferrer"
    >
      {short(hash)} <Icon name="external" size={15} />
    </a>
  );
}
