import type { MetadataRoute } from "next";

/** PWA: сайт можно установить на телефон и компьютер как приложение (иконка щита TODAY Scholars). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "TODAY Scholars",
    short_name: "TODAY Scholars",
    description: "Личный кабинет TODAY Scholars: SAT, менторство, отчёты для родителей.",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    lang: "ru",
    background_color: "#172335",
    theme_color: "#172335",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
