"use client";

import { use } from "react";
import { RedirectTo } from "@/components/RedirectTo";
import { blockHref } from "@/lib/student-tabs";

/** Старый адрес: Vision Map теперь во вкладке «Будущее». */
export default function ParentVisionPage({ params }: { params: Promise<{ studentToken: string }> }) {
  const { studentToken } = use(params);
  return <RedirectTo href={`/parent/${studentToken}${blockHref("sec-vision")}`} />;
}
