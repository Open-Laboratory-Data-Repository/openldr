import { describe, it, expect } from 'vitest';
import { parseThirdPartyList, imageRefs, badImageRefs, replaceDigest, pinnedRef } from './third-party';

const D1 = `sha256:${'a'.repeat(64)}`;
const D2 = `sha256:${'b'.repeat(64)}`;
const list = parseThirdPartyList(JSON.stringify({
  images: [{ name: 'postgres', upstream: 'postgres:16-alpine', copy: 'ghcr.io/open-laboratory-data-repository/postgres:16-alpine', digest: D1 }],
  exceptions: [{ image: 'mcr.microsoft.com/mssql/server:2022-latest', reason: 'licence' }],
}));

describe('imageRefs', () => {
  it('reads compose image lines', () => {
    const text = 'services:\n  db:\n    image: postgres:16-alpine\n  x:\n    image: "nginx:1.27"\n';
    expect(imageRefs(text, 'compose')).toEqual(['postgres:16-alpine', 'nginx:1.27']);
  });
  it('reads Dockerfile FROM lines and drops the stage name', () => {
    const text = 'FROM node:22 AS build\nRUN x\nFROM --platform=linux/amd64 nginx:1.27-alpine\n';
    expect(imageRefs(text, 'dockerfile')).toEqual(['node:22', 'nginx:1.27-alpine']);
  });
  it('ignores a FROM that names an earlier stage', () => {
    expect(imageRefs('FROM node:22 AS build\nFROM build AS final\n', 'dockerfile')).toEqual(['node:22']);
  });
  it('reads list-item image lines in compose', () => {
    const text = 'services:\n  dbs:\n    - image: nginx:1.27\n    - image: postgres:16-alpine\n';
    expect(imageRefs(text, 'compose')).toEqual(['nginx:1.27', 'postgres:16-alpine']);
  });
  it('reads indented FROM lines in Dockerfile', () => {
    const text = '  FROM node:22 AS build\n  RUN x\n  FROM --platform=linux/amd64 nginx:1.27-alpine\n';
    expect(imageRefs(text, 'dockerfile')).toEqual(['node:22', 'nginx:1.27-alpine']);
  });
});

describe('imageRefs from a shell or PowerShell script', () => {
  it('reads the image after docker run, skipping flags and their values', () => {
    const text = 'CERT_ERR="$(docker run --rm -v "$DIR:/certs" -e A=b --name x -p 80:80 -d alpine/openssl req -x509)"\n';
    expect(imageRefs(text, 'script')).toEqual(['alpine/openssl']);
  });
  it('follows a shell line continuation', () => {
    const text = 'docker run --rm -v "$D:/certs" \\\n  ghcr.io/x/openssl:3@sha256:abc \\\n  req -x509\n';
    expect(imageRefs(text, 'script')).toEqual(['ghcr.io/x/openssl:3@sha256:abc']);
  });
  it('follows a PowerShell backtick continuation', () => {
    const text = '$o = & docker run --rm -v "${mount}:/certs" `\n  alpine/openssl `\n  req -x509\n';
    expect(imageRefs(text, 'script')).toEqual(['alpine/openssl']);
  });
  it('reads every docker run in the file', () => {
    const text = 'docker run --rm a:1 x\ndocker run -it b:2\n';
    expect(imageRefs(text, 'script')).toEqual(['a:1', 'b:2']);
  });
  it('ignores a comment that mentions docker run', () => {
    expect(imageRefs('# docker run --rm bad:1\necho hi\n', 'script')).toEqual([]);
  });
  it('returns nothing for a script with no docker run', () => {
    expect(imageRefs('docker compose up -d\n', 'script')).toEqual([]);
  });
});

describe('badImageRefs', () => {
  it('accepts a pinned copy from the list', () => {
    expect(badImageRefs([pinnedRef(list.images[0]!)], list)).toEqual([]);
  });
  it('accepts our own images', () => {
    expect(badImageRefs(['ghcr.io/open-laboratory-data-repository/openldr-api:${OPENLDR_VERSION:-latest}'], list)).toEqual([]);
  });
  it('accepts a listed exception', () => {
    expect(badImageRefs(['mcr.microsoft.com/mssql/server:2022-latest'], list)).toEqual([]);
  });
  it('rejects a vendor image', () => {
    expect(badImageRefs(['postgres:16-alpine'], list)).toEqual(['postgres:16-alpine']);
  });
  it('rejects a copy without the digest', () => {
    expect(badImageRefs(['ghcr.io/open-laboratory-data-repository/postgres:16-alpine'], list)).toHaveLength(1);
  });
  it('rejects a copy pinned to a stale digest', () => {
    expect(badImageRefs([`ghcr.io/open-laboratory-data-repository/postgres:16-alpine@${D2}`], list)).toHaveLength(1);
  });
  it('rejects a copy when that list entry has an empty digest', () => {
    const listWithEmpty = parseThirdPartyList(JSON.stringify({
      images: [{ name: 'nginx', upstream: 'nginx:1.27-alpine', copy: 'ghcr.io/open-laboratory-data-repository/nginx:1.27-alpine', digest: '' }],
      exceptions: [],
    }));
    expect(badImageRefs(['ghcr.io/open-laboratory-data-repository/nginx:1.27-alpine'], listWithEmpty)).toHaveLength(1);
  });
});

describe('parseThirdPartyList', () => {
  it('refuses an entry whose copy is not under our GHCR org', () => {
    expect(() => parseThirdPartyList(JSON.stringify({
      images: [{ name: 'x', upstream: 'x:1', copy: 'docker.io/x:1', digest: '' }], exceptions: [],
    }))).toThrow(/ghcr\.io\/open-laboratory-data-repository/);
  });
});

describe('replaceDigest', () => {
  it('swaps the digest on every pinned reference to that copy', () => {
    const copy = 'ghcr.io/open-laboratory-data-repository/postgres:16-alpine';
    const text = `image: ${copy}@${D1}\nFROM ${copy}@${D1} AS x\n`;
    expect(replaceDigest(text, copy, D1, D2)).toBe(`image: ${copy}@${D2}\nFROM ${copy}@${D2} AS x\n`);
  });
});

// Central management slice 5: the app images take their registry from OPENLDR_REGISTRY, so a live
// check can use a local registry. The default is still ours, and only that default counts as ours.
describe('our images behind OPENLDR_REGISTRY', () => {
  const list = { images: [], exceptions: [] } as unknown as Parameters<typeof badImageRefs>[1];
  it('counts the variable as ours only when its default is our registry', () => {
    expect(badImageRefs(['${OPENLDR_REGISTRY:-ghcr.io/open-laboratory-data-repository}/openldr-api:${OPENLDR_VERSION:-latest}'], list)).toEqual([]);
    expect(badImageRefs(['${OPENLDR_REGISTRY:-docker.io/evil}/openldr-api:1'], list)).toHaveLength(1);
    expect(badImageRefs(['${OPENLDR_REGISTRY}/openldr-api:1'], list)).toHaveLength(1);
    expect(badImageRefs(['${OPENLDR_UPDATER_IMAGE:-${OPENLDR_REGISTRY:-ghcr.io/open-laboratory-data-repository}/openldr-updater:${OPENLDR_VERSION:-latest}}'], list)).toEqual([]);
    expect(badImageRefs(['${OPENLDR_UPDATER_IMAGE:-docker.io/evil/x:1}'], list)).toHaveLength(1);
  });
});

