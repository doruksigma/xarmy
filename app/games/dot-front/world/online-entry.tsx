"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { worldOnlineCopy as copy } from "./online-copy";

const WorldOnlineClient = dynamic(() => import("./online-client"), {
  ssr: false,
  loading: () => <p role="status">{copy.loading}</p>,
});

export default function WorldOnlineEntry() {
  const router = useRouter();
  return <WorldOnlineClient onBack={() => router.push("/games/dot-front/world")} />;
}
