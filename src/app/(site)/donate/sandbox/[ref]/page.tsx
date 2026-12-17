import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFlags } from "@/config/flags";
import { SUPPORTED_CURRENCIES, getPaymentProvider } from "@/payments";
import { SandboxCheckout } from "@/components/SandboxCheckout";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sandbox checkout", robots: { index: false, follow: false } };

export default async function SandboxPage({ params, searchParams }: { params: Promise<{ ref: string }>; searchParams: Promise<{ kind?: string; amount?: string; currency?: string }> }) {
  const flags = await getFlags();
  const { ref } = await params;
  const sp = await searchParams;
  const amount = Number(sp.amount);
  if (!flags.payments || !getPaymentProvider().sandbox || !/^sbx_[a-f0-9]{24}$/.test(ref)) notFound();
  if (!Number.isInteger(amount) || amount < 1 || !(SUPPORTED_CURRENCIES as readonly string[]).includes(sp.currency ?? "") || (sp.kind !== "one_time" && sp.kind !== "recurring")) notFound();
  return (
    <main id="main">
      <SandboxCheckout providerRef={ref} kind={sp.kind} amountMinor={amount} currency={sp.currency!} />
    </main>
  );
}
