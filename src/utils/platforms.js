// Streaming platforms for the Platforms page.
//
// TMDB lists ~960 "watch providers" worldwide, mostly tiny services and
// "… Amazon Channel" / "… with Ads" copies, ranked only per country, so the
// list is picked by hand, best known first.
//   id      TMDB watch-provider id (its titles: /discover ?with_watch_providers)
//   region  country whose catalogue is shown: AU where the platform is there,
//           else its home market (TMDB availability differs per country)
//   network TMDB TV network id (its wordmark logo)
//   logo    that network's logo path on TMDB's image CDN (image.tmdb.org) —
//           nothing is bundled in the app. `icon: true` = no wordmark on TMDB,
//           the square app icon is used instead.
//   color   brand colour for the tile background
//   white   logo is dark on TMDB: shown white so it reads on the tile

export const PLATFORMS = [
  { id: 8, name: "Netflix", region: "AU", network: 213, logo: "/wwemzKWzjKYJFfCeiB57q3r4Bcm.png", color: "#e50914" },
  { id: 119, name: "Prime Video", region: "AU", network: 1024, logo: "/w7HfLNm9CWwRmAMU58udl2L7We7.png", color: "#00a8e1", white: true },
  { id: 337, name: "Disney+", region: "AU", network: 2739, logo: "/1edZOYAfoyZyZ3rklNSiUpXX30Q.png", color: "#113ccf", white: true },
  { id: 350, name: "Apple TV+", region: "AU", network: 2552, logo: "/bngHRFi794mnMq34gfVcm9nDxN1.png", color: "#3a3a3c", white: true },
  { id: 1899, name: "HBO Max", region: "AU", network: 3186, logo: "/nmU0UMDJB3dRRQSTUqawzF2Od1a.png", color: "#5822b4", white: true },
  { id: 15, name: "Hulu", region: "US", network: 453, logo: "/pqUTCleNUiTLAVlelGxUgWn1ELh.png", color: "#0e8a4c" },
  { id: 531, name: "Paramount+", region: "AU", network: 4330, logo: "/fi83B1oztoS47xxcemFdPMhIzK.png", color: "#0064ff", white: true },
  { id: 386, name: "Peacock", region: "US", network: 3353, logo: "/gIAcGTjKKr0KOHL5s4O36roJ8p7.png", color: "#4a4a4a", white: true },
  { id: 526, name: "AMC+", region: "AU", network: 4661, logo: "/hECpNxPnJowi91GQ1uAXevmk2g1.png", color: "#8a6d2b" },
  { id: 283, name: "Crunchyroll", region: "AU", network: 1112, logo: "/qqyXcZlJQKlRmAD1TCKV7mGLQlt.png", color: "#f47521" },
  { id: 2336, name: "JioHotstar", region: "IN", network: 8036, logo: "/f4UwAB8E6DEQfFhyKEH4NEvwYRt.png", color: "#2b3cc2", white: true },
  { id: 232, name: "ZEE5", region: "AU", network: 2590, logo: "/q6meEcCbZXTb1cDbJ7bl1ITorAa.png", color: "#8230c6" },
  { id: 237, name: "Sony LIV", region: "IN", network: 2646, logo: "/1PAnuglMmNBiUSFn6HWWtE7GOAJ.png", color: "#4a4a4a" },
  { id: 21, name: "Stan", region: "AU", network: 1255, logo: "/1akCJMjyZsiS4v3NTJD5Y0LFZ4R.png", color: "#0072fb" },
  { id: 385, name: "BINGE", region: "AU", network: 5490, logo: "/9illumn22MCCbsmLsDC4yw8EOND.png", color: "#3a2a8c" },
  { id: 524, name: "Discovery+", region: "GB", network: 4353, logo: "/1D1bS3Dyw4ScYnFWTlBOvJXC3nb.png", color: "#2175d9", white: true },
  { id: 43, name: "Starz", region: "US", network: 318, logo: "/qx3Y9LCaK4mq1ykFuDIfjshlo3U.png", color: "#4a4a4a" },
  { id: 34, name: "MGM+", region: "US", network: 6219, logo: "/4umnsbif8tOc6ILCmeO0pqRXWFP.png", color: "#4a4a4a" },
  { id: 151, name: "BritBox", region: "AU", network: 4025, logo: "/n8YeTJow7qmgfjgoQ51Xi2MQezB.png", color: "#6a2c91" },
  { id: 99, name: "Shudder", region: "AU", network: 2949, logo: "/Ap2jtXPy3QlLMi1GYLtasq7VoN3.png", color: "#4a4a4a" },
  { id: 11, name: "MUBI", region: "AU", network: 8303, logo: "/ltHubSF7YTefDDE62BNlxROYnxc.png", color: "#001489", white: true },
  { id: 430, name: "HIDIVE", region: "US", network: 7645, logo: "/9y3fe4QQnJChSeDLnUR9G7yhHHM.png", color: "#00aeef" },
  { id: 344, name: "Rakuten Viki", region: "US", network: 1390, logo: "/fI8M458jw2AjOBplniisgdhhVzN.png", color: "#1a9be6" },
  { id: 309, name: "Sun NXT", region: "AU", network: 9155, logo: "/9X2ZRtcC3R72O7jFwVmYu8I6stI.png", color: "#f28c00" },
  { id: 532, name: "aha", region: "US", network: 3758, logo: "/whVDNlpH9Z9gqU3v6m4o4stnjgX.png", color: "#ff6a00" },
  { id: 315, name: "Hoichoi", region: "AU", network: 2139, logo: "/qVqRSAy79VGjfN4qyeypuS5vLX1.png", color: "#e31e24" },
  { id: 230, name: "Crave", region: "CA", network: 1344, logo: "/xlVkcuR2NqruUHh8gPaAw9BvOCT.png", color: "#0a6cff" },
  { id: 39, name: "NOW", region: "GB", network: 1596, logo: "/oRTdpuqVyVjQAE1h72BEE5Zxo5E.png", color: "#00a19a", white: true },
  { id: 38, name: "BBC iPlayer", region: "GB", network: 1155, logo: "/an0NpVNUK445AWDQTaLIFuL3isE.png", color: "#e5007e" },
  { id: 41, name: "ITVX", region: "GB", network: 5871, logo: "/9NZkB99XBofL8XCBV19lKEfhAkU.png", color: "#4a4a4a", white: true },
  { id: 135, name: "ABC iview", region: "AU", network: 1327, logo: "/yQrlu1TLTWLc4QSCsC1N7M7lGoz.png", color: "#00c7d3" },
  { id: 132, name: "SBS On Demand", region: "AU", network: 6038, logo: "/9rSJbgItFQgSXOAcDSSvhWpSMjG.png", color: "#d6a400" },
  { id: 246, name: "7plus", region: "AU", network: 6883, logo: "/nhp23IYeFqZm4J2ZseUzSPuZ1UM.png", icon: true, color: "#e30613" },
  { id: 378, name: "9Now", region: "AU", network: 7089, logo: "/vNjjmsvvJx48MONvpp61EYVSztG.png", color: "#0099ff" },
  { id: 73, name: "Tubi", region: "AU", network: 5187, logo: "/8OAFRLPQ4w888UDkDtnXpdnRfEQ.png", color: "#7408ff" },
  { id: 300, name: "Pluto TV", region: "US", network: 3245, logo: "/89GYRh3fY08013nSFv83ilA1qqp.png", color: "#c9b800" },
  { id: 538, name: "Plex", region: "AU", network: 9758, logo: "/oy6tQ6wEtQeNJ55meysFms1SYlj.png", color: "#e5a00d" },
];

/** Tile background: the brand colour, strong at the top, fading into the page. */
export const platformTileBg = (color) =>
  `linear-gradient(165deg, ${color}e6 0%, ${color}99 45%, ${color}33 100%), #141414`;
