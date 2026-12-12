import { Header } from './components/Header';
import { Hero } from './components/Hero';
import { Details } from './components/Details';
import { Gallery } from './components/Gallery';
import { RSVP } from './components/RSVP';
import { GuestPhotos } from './components/GuestPhotos';
import { Gifts } from './components/Gifts';
import { ThankYouPopup } from './components/ThankYouPopup';
import { OptionalDay } from './components/OptionalDay';
import { Hotels } from './components/Hotels';
import { Footer } from './components/Footer';
import { Blocked } from './components/Blocked';
import { GuestProvider, useGuest } from './context/GuestContext';
import { GiftProvider } from './context/GiftContext';
import { useReveal } from './hooks/useReveal';
import { Trans } from '@lingui/react/macro';

function GuestSite() {
  const { status, variant } = useGuest();
  useReveal();

  if (status === 'blocked') {
    return <Blocked />;
  }

  return (
    <>
      <a className="skip-link" href="#main">
        <Trans>Skip to content</Trans>
      </a>
      <Header />
      <main id="main">
        <Hero />
        <Details variant={variant} />
        <RSVP />
        <Gallery />
        <GuestPhotos />
        <Gifts />
        <OptionalDay />
        <Hotels />
      </main>
      <Footer />
      <ThankYouPopup />
    </>
  );
}

export default function App() {
  return (
    <GuestProvider>
      <GiftProvider>
        <GuestSite />
      </GiftProvider>
    </GuestProvider>
  );
}