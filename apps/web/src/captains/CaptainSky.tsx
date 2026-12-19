const lights = {
  moon: "#ffe6bd",
  cloud: "#ffe7db",
  sparkle: "#ffedda",
  star: "#fff1d6",
  lamp: "#ffd49e",
  reflection: "#ffcb86",
};

const skies = {
  atlas: [
    "#232450",
    "#393774",
    "#505198",
    "#706fc0",
    "#9585cd",
    "#e49dc0",
    "#ffc6a3",
    "#7767ad",
    "#443f80",
    "#26264e",
    "#1b1b3e",
    "#aba0ef",
  ],
  scout: [
    "#532e52",
    "#86405b",
    "#af5057",
    "#d57158",
    "#ed965e",
    "#ffc578",
    "#ffe4a1",
    "#ba6762",
    "#7b394d",
    "#46233b",
    "#331b36",
    "#ffac73",
  ],
  relay: [
    "#102852",
    "#1f497b",
    "#2969a1",
    "#408dc3",
    "#75b9d6",
    "#a6dcdb",
    "#fff2ca",
    "#5985a7",
    "#335983",
    "#15365a",
    "#0e2443",
    "#9fd8f6",
  ],
  fern: [
    "#0c3339",
    "#17484e",
    "#196462",
    "#2e907c",
    "#68ab83",
    "#b9d888",
    "#fff2ad",
    "#518578",
    "#2b5c59",
    "#163d40",
    "#0f2c35",
    "#9adeac",
  ],
};

export function CaptainSky({ avatar }: { avatar: string }) {
  const sky =
    avatar === "fern" || avatar === "relay" || avatar === "scout" ? skies[avatar] : skies.atlas;
  return (
    <svg
      aria-hidden="true"
      className="absolute inset-0 size-full"
      viewBox="0 0 540 86"
      preserveAspectRatio="xMaxYMid slice"
      shapeRendering="crispEdges"
    >
      <rect width="540" height="86" fill={sky[0]} />
      <path fill={sky[1]} d="M0 9h540v77H0z" />
      <path fill={sky[2]} d="M0 21h540v65H0z" />
      <path fill={sky[3]} d="M0 32h540v54H0z" />
      <path fill={sky[4]} d="M0 42h540v44H0z" />
      <path fill={sky[5]} d="M0 52h540v34H0z" />
      <path fill={sky[6]} d="M0 60h540v26H0z" />
      <path
        className="@max-md:translate-x-[62px] @max-md:-translate-y-[7px]"
        fill={lights.moon}
        d="M436 18h10v2h4v3h3v4h2v10h-2v4h-3v3h-4v2h-10v-2h-4v-3h-3v-4h-2V27h2v-4h3v-3h4z"
      />
      <path
        fill={lights.cloud}
        d="M410 36h19v2h-19zM415 34h7v2h-7zM445 42h32v2h-32zM453 40h16v2h-16zM309 47h50v2h-50zM330 44h16v3h-16zM498 28h42v2h-42zM505 26h20v2h-20z"
        opacity=".6"
      />
      <path stroke={lights.sparkle} d="M399 8v7m-3-3.5h6m86 6v5m-2-2.5h4M315 6v4m-2-2h4" />
      <path
        fill={lights.star}
        d="M350 12h2v2h-2zM374 24h1v1h-1zM417 23h1v1h-1zM521 7h2v2h-2zM507 20h1v1h-1zM463 9h1v1h-1zM291 29h2v2h-2zM270 7h1v1h-1zM188 17h2v2h-2zM216 27h1v1h-1zM238 16h1v1h-1zM369 5h1v1h-1z"
      />
      <path
        fill={sky[7]}
        d="M0 62h180v-6h30v-4h10v-5h8v-4h11v3h7v4h9v4h9v3h22v4h33v-6h18v-4h19v-3h9v-4h8v-4h6v3h5v4h6v3h9v6h14v5h10v4h34v-3h13v-6h9v-4h7v-5h5v-5h7v-4h5v4h6v4h5v5h8v4h18v31H0z"
      />
      <path
        fill={sky[8]}
        d="M0 78V56h170v-7h20v6h9v5h14v5h18v4h37v-7h17v-4h14v-5h8v-4h8v-5h7v4h6v5h8v5h12v5h14v5h15v4h34v-4h21v-3h8v-5h9v-5h13v4h9v4h25v-4h10v-6h13v-5h21v38H0z"
      />
      <path
        fill={sky[9]}
        d="M0 86V67h216v5h50v6h73v-4h14v-3h14v-4h20v-3h11v4h10v4h14v4h20v3h22v-3h17v-4h13v-3h18v-5h15v-4h13v26z"
      />
      <g fill={sky[10]}>
        <path d="M366 71V55h3v-5h4v-4h6v-2h10v2h6v4h4v5h3v16zM362 56h44v3h-44zM374 46V33h2v13zM372 31h6v3h-6zM404 70v-8h9v8z" />
        <path d="M492 74v-8h2v-6h2v-7h2v7h2v6h2v8zM516 69V57h2v-6h2v-7h2v7h2v6h2v12zM335 81V70h2v-6h2v-6h2v6h2v6h2v11z" />
      </g>
      <path fill={sky[11]} d="M382 45h7v2h5v3h3v4h-5v-3h-4v-3h-6z" />
      <path
        fill={lights.lamp}
        d="M374 30h2v3h-2zM385 61h3v4h-3zM391 61h3v4h-3zM397 61h3v4h-3zM406 64h3v3h-3z"
      />
      <path
        fill={sky[10]}
        d="M528 86V68h-5v-3h4v-4h-2v-3h3v-4h2v4h2v3h-1v4h4v3h-5v18zM306 86V73h-4v-3h3v-4h1v-4h2v4h1v4h3v3h-4v13z"
      />
      <path
        fill={lights.reflection}
        opacity=".75"
        d="M354 79h7v1h-7zM368 75h5v1h-5zM421 78h8v1h-8zM436 82h4v1h-4zM395 72h2v1h-2z"
      />
    </svg>
  );
}
