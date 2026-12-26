import React, { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { LoaderCircle } from "lucide-react";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import { usePrefersReducedMotion } from "../../../app/hooks/usePrefersReducedMotion";
import { safeInternalPath } from "../authCallback";

const authCarouselImages = [
  { src: "/img/agent-carousel/forest-mist.jpg", alt: "Blue mist over a forest canopy" },
  { src: "/img/agent-carousel/alpine-panorama.jpg", alt: "Alpine peaks above the clouds" },
  { src: "/img/agent-carousel/mountain-valley.jpg", alt: "A misty mountain valley at blue hour" },
  { src: "/img/agent-carousel/blossom-branch.jpg", alt: "Blue blossoms against a midnight sky" },
  { src: "/img/agent-carousel/blue-petals.jpg", alt: "Vivid blue flower petals" },
  {
    src: "/img/agent-carousel/cobalt-flower.jpg",
    alt: "A cobalt flower against a soft blue background",
  },
];

const AuthImageCarousel: React.FC = () => {
  const reducedMotion = usePrefersReducedMotion();
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (reducedMotion) return;
    const timer = window.setInterval(
      () => setActive((current) => (current + 1) % authCarouselImages.length),
      6000
    );
    return () => window.clearInterval(timer);
  }, [reducedMotion]);

  return (
    <div
      className="absolute inset-0 -z-20 overflow-hidden bg-[#071b3f]"
      role="region"
      aria-label="Sara visual preview"
      aria-roledescription="carousel"
    >
      {authCarouselImages.map((image, index) => (
        <img
          key={image.src}
          src={image.src}
          alt={index === active ? image.alt : ""}
          aria-hidden={index !== active}
          loading={index === 0 ? "eager" : "lazy"}
          decoding="async"
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ease-in-out motion-reduce:transition-none ${index === active ? `agent-slide-motion agent-slide-motion-${index + 1} opacity-100` : "opacity-0"}`}
        />
      ))}
      <div
        className="absolute inset-x-0 bottom-0 flex justify-center gap-1.5 pb-4 lg:justify-start lg:pl-14 xl:pl-20"
        aria-label="Carousel position"
      >
        {authCarouselImages.map((image, index) => (
          <button
            key={image.src}
            type="button"
            aria-label={`Show image ${index + 1}: ${image.alt}`}
            aria-current={index === active ? "true" : undefined}
            onClick={() => setActive(index)}
            className={`h-1 border-0 p-0 transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-white ${index === active ? "w-7 bg-white" : "w-3 bg-white/45 hover:bg-white/75"}`}
          />
        ))}
      </div>
    </div>
  );
};

function signInErrorMessage(error: string): string {
  const message = error.toLowerCase();
  if (message.includes("not configured")) return error;
  if (
    message.includes("provider") &&
    (message.includes("disabled") || message.includes("not enabled"))
  ) {
    return "Google sign-in isn’t enabled in the Supabase project yet.";
  }
  if (message.includes("failed to fetch")) {
    return "Connection issue. Check your internet and try again.";
  }
  return "We couldn’t start Google sign-in. Please try again.";
}

const Brand: React.FC = () => (
  <Link
    to="/"
    className="group inline-flex items-center gap-2.5 no-underline transition-opacity hover:opacity-85"
    aria-label="Sara home"
  >
    <img
      src="/logos/brand-logo.png"
      alt=""
      className="h-9 w-9 shrink-0 object-contain transition-transform group-hover:scale-105 [[data-color-scheme='dark']_&]:invert"
    />
    <img
      src="/logos/sara.png"
      alt="Sara"
      className="h-[20px] w-auto object-contain brightness-0 [[data-color-scheme='dark']_&]:invert"
    />
  </Link>
);

const GoogleMark: React.FC = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 shrink-0">
    <path
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      fill="#4285F4"
    />
    <path
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      fill="#34A853"
    />
    <path
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
      fill="#FBBC05"
    />
    <path
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
      fill="#EA4335"
    />
  </svg>
);

export const AuthPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const redirectState = location.state as {
    from?: { pathname?: string; search?: string; hash?: string };
  } | null;
  const redirectTo = safeInternalPath(
    redirectState?.from?.pathname
      ? `${redirectState.from.pathname}${redirectState.from.search ?? ""}${redirectState.from.hash ?? ""}`
      : null
  );
  const [searchParams] = useSearchParams();
  const { user, loading, signIn, signInError } = useChatAuth();
  const [googleSubmitting, setGoogleSubmitting] = useState(false);

  useEffect(() => {
    if (!loading && user) navigate(redirectTo, { replace: true, viewTransition: true });
  }, [loading, navigate, redirectTo, user]);

  const handleGoogle = async () => {
    setGoogleSubmitting(true);
    await signIn();
    setGoogleSubmitting(false);
  };

  return (
    <main className="grid min-h-full w-full bg-white text-neutral-900 lg:min-h-full lg:grid-cols-[1.08fr_0.92fr]">
      <section
        aria-label="Discover Sara"
        className="group relative isolate flex min-h-[230px] flex-col justify-end overflow-hidden bg-neutral-950 px-7 py-8 sm:min-h-[280px] sm:px-10 sm:py-10 lg:min-h-full lg:px-14 lg:py-14 xl:px-20 xl:py-16"
      >
        <video
          aria-hidden="true"
          autoPlay
          loop
          muted
          playsInline
          poster="/videos/hero-poster.jpg"
          className="absolute inset-0 -z-20 h-full w-full object-cover"
        >
          <source src="/videos/hero-bg.mp4" type="video/mp4" />
        </video>
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-gradient-to-t from-black/75 via-black/35 to-black/25"
        />
        <div
          style={{ color: "#ffffff" }}
          className="mx-auto w-full max-w-[520px] text-center lg:my-auto lg:text-left"
        >
          <h2 className="m-0 max-w-[500px] text-[28px] font-normal leading-[1.08] tracking-[-0.035em] sm:text-[36px] lg:text-[42px] xl:text-[48px]">
            Learn, build, and become.
          </h2>
        </div>
      </section>

      <section className="feature-rise flex min-h-[520px] items-center justify-center px-6 py-12 sm:px-10 lg:min-h-full lg:px-12 xl:px-16">
        <div className="w-full max-w-[420px] text-left">
          <div className="mb-9 flex flex-col items-start">
            <Brand />
            <h1 className="mt-9 text-[28px] font-medium tracking-[-0.04em] text-neutral-950 sm:text-[32px]">
              Continue to Sara
            </h1>
          </div>

          {searchParams.has("erased") && (
            <p
              role="status"
              className="mb-5 rounded-md border border-neutral-200 bg-neutral-50 px-3.5 py-3 text-left text-[13px] leading-5 text-neutral-800"
            >
              Your data is erased. You can sign in again to start fresh.
            </p>
          )}

          {signInError && (
            <p
              role="alert"
              className="mb-5 rounded-md border border-red-200 bg-red-50 px-3.5 py-3 text-left text-[13px] leading-5 text-red-800"
            >
              {signInErrorMessage(signInError)}
            </p>
          )}

          <button
            type="button"
            onClick={handleGoogle}
            disabled={googleSubmitting || loading}
            aria-busy={googleSubmitting}
            className="group flex h-14 w-full items-center justify-center gap-3 rounded-lg border border-neutral-300 bg-white text-[15px] font-medium text-neutral-900 shadow-[0_1px_2px_rgba(15,23,42,0.08)] transition-[background-color,box-shadow,transform,border-color] duration-150 hover:border-neutral-400 hover:bg-neutral-50 hover:shadow-[0_2px_5px_rgba(15,23,42,0.1)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 focus-visible:ring-offset-2 active:translate-y-px active:shadow-none disabled:cursor-wait disabled:opacity-60"
          >
            {googleSubmitting ? (
              <LoaderCircle size={16} className="animate-spin text-neutral-500" />
            ) : (
              <GoogleMark />
            )}
            <span>Continue with Google</span>
          </button>

          <Link
            to="/reset-password"
            className="mt-5 inline-flex min-h-11 items-center text-sm font-medium text-neutral-600 underline decoration-neutral-300 underline-offset-4 transition hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 focus-visible:ring-offset-2"
          >
            Forgot your password?
          </Link>

          <p className="mt-5 max-w-[390px] text-[12px] leading-[1.6] text-neutral-500">
            By continuing, you agree to our{" "}
            <Link
              to="/terms"
              className="text-neutral-700 underline transition-colors hover:text-neutral-950"
            >
              Terms of Service
            </Link>{" "}
            and{" "}
            <Link
              to="/privacy"
              className="text-neutral-700 underline transition-colors hover:text-neutral-950"
            >
              Privacy Policy
            </Link>
            .
          </p>
        </div>
      </section>
    </main>
  );
};

export default AuthPage;
