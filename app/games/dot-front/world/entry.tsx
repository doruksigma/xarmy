"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { copy } from "../copy";

const WorldClient = dynamic(() => import("./client"), {
  ssr: false,
  loading: () => <p role="status">{copy.worldLoading}</p>,
});

export default function WorldEntry() {
  const router = useRouter();
  return <WorldClient onBack={() => router.push("/games/dot-front")} />;
}
