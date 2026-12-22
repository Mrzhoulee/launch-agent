import type { Metadata } from "next";

/**
 * A made up brand for showing Sales in meetings. Its contact address is Ignita's own inbox,
 * so a demo email that Find emails picks up and the founder approves lands back at Ignita.
 */
export const metadata: Metadata = {
  title: "Kanom Kiln, Thai desserts baked in Bangkok (demo brand)",
  description: "Kanom Kiln is a demo brand made by Ignita to show how Sales finds people and their emails.",
  robots: { index: false, follow: false },
};

const BOXES = [
  { name: "Morning Box", price: "390 THB", what: "Six kanom chan layers, four khanom krok and two pandan custard cups." },
  { name: "Mango Tart Box", price: "450 THB", what: "Eight mango sticky rice tarts with salted coconut cream, baked that morning." },
  { name: "Office Box", price: "1,200 THB", what: "Thirty mixed Thai sweets for a team of ten, delivered before 10 AM." },
];

export default function KanomKilnPage() {
  return (
    <div className="min-h-screen bg-[#fbf6ee] text-[#3b2a1a]">
      <p className="bg-[#3b2a1a] px-4 py-2 text-center text-[13px] text-[#fbf6ee]">
        Demo brand. Kanom Kiln is made up by Ignita to show how Sales works. It is not a real company.
      </p>

      <header className="mx-auto flex max-w-5xl items-center justify-between px-6 py-6">
        <p className="text-[22px] font-semibold tracking-tight">Kanom Kiln</p>
        <a href="#waitlist" className="rounded-full bg-[#c2562b] px-4 py-2 text-[14px] font-semibold text-white">
          Join the waitlist
        </a>
      </header>

      <main className="mx-auto max-w-5xl px-6 pb-20">
        <section className="py-10 sm:py-16">
          <p className="text-[14px] font-semibold tracking-wide text-[#c2562b] uppercase">Online shop opens January 15, 2027</p>
          <h1 className="mt-3 max-w-3xl text-[40px] leading-[1.05] font-semibold sm:text-[56px]">Thai desserts, baked fresh in Bangkok every morning.</h1>
          <p className="mt-5 max-w-2xl text-[18px] leading-relaxed">
            Kanom chan, khanom krok and mango sticky rice tarts, boxed by hand and delivered across Bangkok the same day. The first 100 orders get free delivery.
          </p>
        </section>

        <section className="grid gap-4 sm:grid-cols-3">
          {BOXES.map((b) => (
            <div key={b.name} className="rounded-2xl border border-[#e8dccb] bg-white p-5">
              <p className="text-[18px] font-semibold">{b.name}</p>
              <p className="mt-1 text-[15px] text-[#c2562b]">{b.price}</p>
              <p className="mt-3 text-[15px] leading-relaxed">{b.what}</p>
            </div>
          ))}
        </section>

        <section className="mt-14 max-w-3xl">
          <h2 className="text-[26px] font-semibold">Who we are</h2>
          <p className="mt-3 text-[17px] leading-relaxed">
            We are two people: a pastry chef who trained in her grandmother&apos;s kitchen in Ayutthaya, and a designer who does everything else. We bake from 4 AM, deliver until noon,
            and do our own marketing at night. Right now we are building our waitlist by hand, one Instagram and LINE message at a time, and we have no plan yet for launch week.
          </p>
        </section>

        <section id="waitlist" className="mt-14 rounded-2xl bg-[#3b2a1a] p-6 text-[#fbf6ee] sm:p-8">
          <h2 className="text-[26px] font-semibold">Get a box on opening day</h2>
          <p className="mt-3 text-[17px] leading-relaxed">
            Email us to join the waitlist, order for your office or ask about wholesale:{" "}
            <a href="mailto:admin@ignita.dev" className="font-semibold underline underline-offset-4">
              admin@ignita.dev
            </a>
          </p>
        </section>
      </main>

      <footer className="border-t border-[#e8dccb] px-6 py-6 text-center text-[13px] text-[#7a6650]">
        Kanom Kiln is a demo brand by{" "}
        <a href="https://ignita.dev" className="underline underline-offset-4">
          Ignita
        </a>
        . Emails to the address above reach Ignita&apos;s own inbox.
      </footer>
    </div>
  );
}
