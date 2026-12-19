export const avatarIds = ["atlas", "scout", "relay", "fern"] as const;

const portraits = {
  atlas: {
    colors: ["#c4b8ff", "#8674e4", "#4e4392", "#2b2453", "#f8f3ff", "#72f6ea"],
    pixels: [
      "       dd       ",
      "      deeed     ",
      "       dd       ",
      "    dddddddd    ",
      "   deaaaaaabd   ",
      "  deaaaaaaaabd  ",
      " ddbddddddddbdd ",
      "dadcdffddffdcdbd",
      "dbdcdffddffdcdbd",
      " ddcdffffffdcdd ",
      "  dbddddddddbd  ",
      "   dbbbbbbbcd   ",
      "    dddddddd    ",
      "  ddbbdeedbbdd  ",
      " dabbbddddbbcbd ",
      " dbcccccccccccd ",
    ],
  },
  scout: {
    colors: ["#ffcf84", "#ff934f", "#c96038", "#542f36", "#fff3c4", "#92e7ff"],
    pixels: [
      "                ",
      "  dd        dd  ",
      "  dad      dad  ",
      "  debddddddbed  ",
      "  daaaaaaaaabd  ",
      " daeeaaaaeeaabd ",
      " dddddddddddddd ",
      "dbdeeeeddeeeedbd",
      "dbdedfeddefdedbd",
      " dbdeeeddeeedbd ",
      "  dbdddccdddbd  ",
      "   dbbeeeebbd   ",
      "    dddddddd    ",
      "   dabeeceeabd   ",
      "  dabbbeebbbbd  ",
      "  dbbbcccccccd  ",
    ],
  },
  relay: {
    colors: ["#a3ddff", "#529ce5", "#3164af", "#183864", "#effaff", "#ffda67"],
    pixels: [
      "          dd    ",
      "        ddfd    ",
      "      ddffd     ",
      "     ddddddd    ",
      "    deaaaaabd   ",
      "   deaaaaaaabd  ",
      "  dbddddddddbdd ",
      "  dddffddffddbad",
      "  dddffddffddbad",
      "  dddddddddddbbd",
      "   daaaaaaaabdd ",
      "    dbbbbbbbd   ",
      "     ddddddd    ",
      "   ddbbbffbbdd  ",
      "  daabbffbbbabd ",
      "  dbbbbfbbbbcbd ",
    ],
  },
  fern: {
    colors: ["#a0efbc", "#41c293", "#258774", "#183f41", "#edffe1", "#f4dd77"],
    pixels: [
      "   ddd   dddd   ",
      "   daadddaabd   ",
      "    dbbdbbbd    ",
      "      dddd      ",
      "    ddaaaadd    ",
      "   deaaaaaabd   ",
      "  deaaaaaaaabd  ",
      " ddaddddddddadd ",
      "daddefdddfeddbbd",
      "dbddefdddfeddbcd",
      " ddaddddddddbdd ",
      "   dbbbbbbbcd   ",
      "    dddddddd    ",
      "   daaadeeaabd  ",
      "  daabbddbbbabd ",
      "  dbbccccccccbd ",
    ],
  },
};

export function CaptainAvatar({ avatar, size = 40 }: { avatar: string; size?: number }) {
  const portrait = portraits[avatarIds.find((id) => id === avatar) ?? "atlas"];
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-end justify-center overflow-hidden"
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.27),
        backgroundColor: portrait.colors[0],
      }}
    >
      <svg
        width="85%"
        height="92%"
        viewBox="0 0 16 16"
        preserveAspectRatio="xMidYMax meet"
        shapeRendering="crispEdges"
      >
        {portrait.colors.map((fill, index) => (
          <path
            key={fill}
            fill={fill}
            d={portrait.pixels
              .map((row, y) =>
                [...row]
                  .map((pixel, x) =>
                    pixel.charCodeAt(0) === 97 + index ? `M${x} ${y}h1v1h-1z` : "",
                  )
                  .join(""),
              )
              .join("")}
          />
        ))}
      </svg>
    </span>
  );
}
