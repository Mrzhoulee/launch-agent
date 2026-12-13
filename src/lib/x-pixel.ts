// X (Twitter) ads pixel. These IDs are public: they appear in every page's source.
export const X_PIXEL_ID = "rn9wv";
export const X_SIGNUP_EVENT = "tw-rn9wv-rn9xo";

/** Set for a few minutes when an account is created, so the sign up is reported to X once. */
export const SIGNUP_COOKIE = "ig_signed_up";

/** The pixel only runs on the live site, not on localhost or preview deployments. */
export const X_PIXEL_HOSTS = /(^|\.)ignita\.dev$/;

/** X's base code, loaded on every page of the live site. */
export function xPixelScript(): string {
  return (
    `if(${X_PIXEL_HOSTS}.test(location.hostname)){` +
    `!function(e,t,n,s,u,a){e.twq||(s=e.twq=function(){s.exe?s.exe.apply(s,arguments):s.queue.push(arguments);},` +
    `s.version='1.1',s.queue=[],u=t.createElement(n),u.async=!0,u.src='https://static.ads-twitter.com/uwt.js',` +
    `a=t.getElementsByTagName(n)[0],a.parentNode.insertBefore(u,a))}(window,document,'script');` +
    `twq('config','${X_PIXEL_ID}');}`
  );
}
