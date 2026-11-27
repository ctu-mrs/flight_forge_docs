import {themes as prismThemes} from 'prism-react-renderer';
import type {Config} from '@docusaurus/types';
import type * as Preset from '@docusaurus/preset-classic';

const config: Config = {
  title: 'FlightForge',
  tagline: 'High-fidelity Unreal Engine simulation for UAV and robotics research',
  favicon: 'img/favicon.ico',

  future: {
    v4: true,
  },

  url: 'https://ctu-mrs.github.io',
  baseUrl: '/flight_forge_docs/',
  organizationName: 'ctu-mrs',
  projectName: 'flight_forge_docs',
  trailingSlash: false,

  onBrokenLinks: 'throw',
  markdown: {
    mermaid: true,
    hooks: {
      onBrokenMarkdownLinks: 'throw',
    },
  },

  i18n: {
    defaultLocale: 'en',
    locales: ['en'],
  },

  // mermaid imports only `select` from sideEffect-free d3, so the bundler drops d3-transition's Selection patch
  clientModules: ['./src/clientModules/d3Transition.ts'],

  themes: [
    '@docusaurus/theme-mermaid',
    [
      '@easyops-cn/docusaurus-search-local',
      {hashed: true, indexBlog: false, highlightSearchTermsOnTargetPage: true},
    ],
  ],

  presets: [
    [
      'classic',
      {
        docs: {
          sidebarPath: './sidebars.ts',
        },
        blog: false,
        theme: {
          customCss: './src/css/custom.css',
        },
      } satisfies Preset.Options,
    ],
  ],

  themeConfig: {
    image: 'img/docusaurus-social-card.jpg',
    colorMode: {
      respectPrefersColorScheme: true,
    },
    navbar: {
      title: 'FlightForge',
      logo: {
        alt: 'FlightForge',
        src: 'img/logo.svg',
      },
      items: [
        {type: 'docSidebar', sidebarId: 'guide', position: 'left', label: 'Guide'},
        {type: 'docSidebar', sidebarId: 'clients', position: 'left', label: 'Clients'},
        {type: 'docSidebar', sidebarId: 'api', position: 'left', label: 'API reference'},
        {type: 'docSidebar', sidebarId: 'development', position: 'left', label: 'Development'},
        {href: 'https://github.com/ctu-mrs/flight_forge', label: 'GitHub', position: 'right'},
      ],
    },
    footer: {
      style: 'dark',
      links: [
        {
          title: 'Docs',
          items: [
            {label: 'Guide', to: '/docs/guide'},
            {label: 'Clients', to: '/docs/clients/overview'},
            {label: 'API reference', to: '/docs/api/protocol'},
          ],
        },
        {
          title: 'Repositories',
          items: [
            {label: 'Unreal plugin', href: 'https://github.com/ctu-mrs/flight_forge'},
            {label: 'Connector (C++ / Python)', href: 'https://github.com/ctu-mrs/mrs_flight_forge_connector'},
            {label: 'ROS 2 node', href: 'https://github.com/ctu-mrs/mrs_uav_unreal_simulation'},
          ],
        },
        {
          title: 'More',
          items: [
            {label: 'Paper (ICRA 2025)', href: 'https://arxiv.org/abs/2502.05038'},
            {label: 'Project website', href: 'https://mrs.fel.cvut.cz/flight-forge'},
            {label: 'Multi-robot Systems Group', href: 'https://mrs.fel.cvut.cz'},
          ],
        },
      ],
      copyright: `Copyright © ${new Date().getFullYear()} Multi-robot Systems Group, Czech Technical University in Prague.`,
    },
    prism: {
      theme: prismThemes.github,
      darkTheme: prismThemes.dracula,
      additionalLanguages: ['bash', 'cpp', 'cmake', 'yaml', 'python', 'json', 'ini', 'csharp'],
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
