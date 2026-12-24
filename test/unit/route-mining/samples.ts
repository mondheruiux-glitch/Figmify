/** Hand-written, minified-looking samples, one per framework. None of it is copied from a real site. */
export const SAMPLES = {
  nextPages: {
    html: '<script id="__NEXT_DATA__" type="application/json">{"props":{},"page":"/","buildId":"b1"}</script>',
    scripts: [
      {
        url: 'http://s.test/_next/static/b1/_buildManifest.js',
        body: 'self.__BUILD_MANIFEST={__rewrites:{},"/":["static/a.js"],sortedPages:["/","/_app","/pricing","/blog/[slug]","/api/x"]}',
      },
    ],
  },
  nextApp: {
    html: '<script src="/_next/static/chunks/app/layout-1a2b3c.js"></script>',
    scripts: [
      { url: 'http://s.test/_next/static/chunks/app/dashboard/page-0a1b2c3d.js', body: '' },
      { url: 'http://s.test/_next/static/chunks/app/(shop)/cart/page-9f9f9f9f.js', body: '' },
      { url: 'http://s.test/_next/static/chunks/app/users/[id]/page-1111aaaa.js', body: '' },
      { url: 'http://s.test/_next/static/chunks/app/page-2222bbbb.js', body: '' },
    ],
  },
  nuxt: {
    html: '<script>window.__NUXT__={}</script>',
    scripts: [
      { url: 'http://s.test/_nuxt/pages/index.abcdef12.js', body: '' },
      { url: 'http://s.test/_nuxt/pages/about.12345678.js', body: '' },
      { url: 'http://s.test/_nuxt/pages/users/_id.deadbeef.js', body: '' },
    ],
  },
  sveltekit: {
    html: '<script>__sveltekit_x={base:""}</script>',
    scripts: [
      {
        url: 'http://s.test/_app/immutable/entry/app.js',
        body: 'export const dictionary = {"/": [~2], "/about": [3], "/blog/[slug]": [4], "/(app)/inbox": [5]};',
      },
    ],
  },
  remix: {
    html: '<script>window.__remixManifest={"routes":{"root":{"id":"root","path":""},"routes/_index":{"id":"routes/_index","parentId":"root","index":true},"routes/docs":{"id":"routes/docs","parentId":"root","path":"docs"},"routes/docs.intro":{"id":"routes/docs.intro","parentId":"routes/docs","path":"intro"}}};</script>',
    scripts: [],
  },
  gatsby: {
    html: '',
    scripts: [
      {
        url: 'http://s.test/webpack-runtime.js',
        body: 'window.___chunkMapping={"component---src-pages-index-js":[1],"component---src-pages-about-js":[2],"component---src-pages-contact-us-js":[3]}',
      },
    ],
  },
  /** Angular, Vue Router and React Router share this shape: nested `children`, relative child paths. */
  routerTable: {
    html: '',
    scripts: [
      {
        url: 'http://s.test/main.js',
        body: 'const r=[{path:"",component:H},{path:"account",component:A,children:[{path:"settings",component:S},{path:"billing/history"}]},{path:"products/:id"},{path:"**"}];',
      },
    ],
  },
  strings: {
    html: '',
    scripts: [
      {
        url: 'http://s.test/app.js',
        body: 'navigate("/welcome");router.push("/team");go({to:"/legacy"});redirect("/old-home");x={href:"/logo.svg"};y={href:"/api/users"};z={to:"/_next/x"};navigate("/files/a.pdf");',
      },
    ],
  },
} as const;
