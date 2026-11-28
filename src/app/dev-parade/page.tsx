"use client";
import { Suspense } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import type { Tribute } from "@/lib/game";
const TributeParade = dynamic(() => import("@/components/parade/tribute-parade"), { ssr: false });
const tributes = Array.from({ length: 24 }, (_, i) => ({ id: "t" + i, district: Math.floor(i / 2) + 1 })) as unknown as Tribute[];
function Inner() {
  const t = Number(useSearchParams().get("t") ?? -2.5);
  return <TributeParade tributes={tributes} myDistrict={7} onDone={() => {}} startAt={t} />;
}
export default function Page() {
  return <Suspense><Inner /></Suspense>;
}
