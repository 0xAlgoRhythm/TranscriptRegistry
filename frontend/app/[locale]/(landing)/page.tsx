import { Navbar } from "@/components/landing/navbar"
import { Hero } from "@/components/landing/hero"
import { NetworkStrip } from "@/components/landing/network-strip"
import { HowItWorks } from "@/components/landing/how-it-works"
import { Features } from "@/components/landing/features"
import { ContactSection } from "@/components/landing/contact-section"
import { CTASection } from "@/components/landing/cta-section"
import { Footer } from "@/components/landing/footer"

export default function Page() {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <Navbar />
      <Hero />
      <NetworkStrip />
      <HowItWorks />
      <Features />
      <CTASection />
      <ContactSection />
      <Footer />
    </main>
  )
}
