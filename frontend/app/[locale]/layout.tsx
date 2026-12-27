import type { Metadata } from "next"
import { IBM_Plex_Mono, Schibsted_Grotesk } from "next/font/google"
import { Analytics } from "@vercel/analytics/next"
import { Web3Provider } from "@/components/providers/web3-provider"
import { SplashScreen } from "@/components/ui/splash-screen"
import { CookieBanner } from "@/components/app/cookie-banner"
import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import "../globals.css"
import { SITE_URL } from "@/lib/site";

// One family for headings and body (Schibsted Grotesk: sturdy, institutional), plus a
// mono used only for record ids, hashes and addresses. globals.css aliases --font-display
// to it, because existing screens still reference the display font.
const sansFont = Schibsted_Grotesk({
	variable: "--font-sans",
	subsets: ["latin"],
	weight: ["400", "500", "600", "700", "800"],
	display: "swap",
})

const monoFont = IBM_Plex_Mono({
	variable: "--font-mono",
	subsets: ["latin"],
	weight: ["400", "500"],
	display: "swap",
})

export const metadata: Metadata = {
	metadataBase: new URL(SITE_URL),
	title: {
		default: "CredAxis — Blockchain Academic Credentials",
		template: "%s | CredAxis",
	},
	description:
		"Issue, manage, and verify academic transcripts on the blockchain. Secure, instant, student-controlled.",
	keywords: [
		"academic credentials", 
		"blockchain transcripts", 
		"student records", 
		"web3 education", 
		"decentralized identity", 
		"university records",
		"transcript evaluation",
		"academic results evaluation",
		"WES alternative",
		"World Education Services",
		"browser compliance",
		"international transcript assessment"
	],
	authors: [{ name: "CredAxis Team" }],
	creator: "CredAxis",
	publisher: "CredAxis",
	robots: {
		index: true,
		follow: true,
		googleBot: {
			index: true,
			follow: true,
			'max-video-preview': -1,
			'max-image-preview': 'large',
			'max-snippet': -1,
		},
	},
	alternates: {
		canonical: "/",
		languages: {
			'en': '/en',
			'es': '/es',
		},
	},
	openGraph: {
		title: "CredAxis — Blockchain Academic Credentials",
		description:
			"Issue, manage, and verify academic transcripts on the blockchain.",
		siteName: "CredAxis",
		locale: "en_US",
		type: "website",
	},
	twitter: {
		card: "summary_large_image",
		title: "CredAxis — Blockchain Academic Credentials",
		description:
			"Issue, manage, and verify academic transcripts on the blockchain.",
	},
}

export default async function RootLayout({
	children,
	params,
}: Readonly<{
	children: React.ReactNode;
	params: Promise<{ locale: string }>;
}>) {
	// Await params since it is an asynchronous context in Next.js 15+
	const { locale } = await params;

	// Providing all messages to the client
	// side is the easiest way to get started
	const messages = await getMessages();

	return (
		<html lang={locale} suppressHydrationWarning>
			<head>
				<script
					type="application/ld+json"
					dangerouslySetInnerHTML={{
						__html: JSON.stringify({
							"@context": "https://schema.org",
							"@type": "SoftwareApplication",
							"name": "CredAxis",
							"applicationCategory": "EducationalApplication",
							"operatingSystem": "Web Browser",
							"description": "CredAxis is a blockchain-based transcript and academic evaluation platform. It serves as a modern alternative to World Education Services (WES) for international transcript assessment, offering instant, cryptographically verifiable academic credentials with full browser compliance.",
							"offers": {
								"@type": "Offer",
								"price": "0",
								"priceCurrency": "USD"
							}
						})
					}}
				/>
			</head>
			<body
				className={`${sansFont.variable} ${monoFont.variable} font-sans antialiased`}
			>
				<NextIntlClientProvider messages={messages}>
					<Web3Provider>
						<SplashScreen>{children}</SplashScreen>
					</Web3Provider>
					<CookieBanner />
				</NextIntlClientProvider>
				<Analytics />
			</body>
		</html>
	)
}

