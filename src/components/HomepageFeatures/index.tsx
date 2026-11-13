import type {ReactNode} from 'react';
import Link from '@docusaurus/Link';
import Heading from '@theme/Heading';
import styles from './styles.module.css';

type Entry = {title: string; to: string; body: string};

const entries: Entry[] = [
  {title: 'Run it', to: '/docs/guide/getting-started/requirements', body: 'Download the packaged simulator, start it, and fly a drone from Python, C++ or ROS 2 in minutes.'},
  {title: 'Sensors', to: '/docs/guide/sensors/overview', body: 'RGB, depth, stereo, fisheye and event cameras, instance segmentation, raster and Livox lidars, rangefinders.'},
  {title: 'Worlds', to: '/docs/guide/worlds/built-in-worlds', body: 'Photorealistic and procedural worlds, weather and time of day, runtime scene editing, Gaussian splats.'},
  {title: 'Clients', to: '/docs/clients/overview', body: 'Python package with Gymnasium and MuJoCo bridges, a C++ client library, and the MRS UAV System ROS 2 node.'},
  {title: 'API reference', to: '/docs/api/protocol', body: 'FlatBuffers messages over one TCP port: every op, every field, the frames and units they use.'},
  {title: 'Extend it', to: '/docs/development/overview', body: 'Build from source on Unreal Engine 5.7, add ops and sensors, package your own build.'},
];

export default function HomepageFeatures(): ReactNode {
  return (
    <section className={styles.features}>
      <div className="container">
        <div className="row">
          {entries.map((e) => (
            <div key={e.title} className="col col--4 margin-bottom--lg">
              <Link to={e.to} className={styles.card}>
                <Heading as="h3">{e.title}</Heading>
                <p>{e.body}</p>
              </Link>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
