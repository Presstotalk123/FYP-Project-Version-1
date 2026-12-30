import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Contact · Akela",
  description: "Get in touch about Akela: general enquiries, pricing and access for your course.",
};

export default function ContactLayout({ children }: { children: React.ReactNode }) {
  return children;
}
