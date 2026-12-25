import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

const hash = (algorithm: string, data: Buffer | string) =>
	createHash(algorithm).update(data).digest('hex');
const escape = (text: string) =>
	encodeURIComponent(text).replaceAll('%2F', '/').replaceAll('%20', '+');

/** A bucket in memory for tests. As S3 does, it keeps a body only when it is whole. */
export async function startFakeS3(bucket: string, page = 1000) {
	const files = new Map<string, Buffer>();
	const requests: { method: string; key: string; authorization: string }[] = [];
	/** What goes wrong with a request, `lost`: it is done, but the answer does not arrive. */
	let fail: (method: string, key: string) => 'cut' | 'lost' | 'denied' | 'busy' | undefined = () =>
		undefined;

	async function answer(request: IncomingMessage, response: ServerResponse) {
		const url = new URL(request.url!, 'http://fake');
		const method = request.method!;
		const key = decodeURIComponent(url.pathname.slice(bucket.length + 2));
		const authorization = request.headers.authorization ?? '';
		requests.push({ method, key, authorization });
		const problem = fail(method, key);
		if (problem === 'cut') {
			request.once('data', () => request.socket.destroy());
			if (method === 'GET' && files.has(key)) {
				const body = files.get(key)!;
				response.writeHead(200, { 'content-length': body.length });
				response.write(body.subarray(0, body.length / 2), () => request.socket.destroy());
			} else if (method !== 'PUT' || request.headers['content-length'] === '0') {
				request.socket.destroy();
			}
			return;
		}
		const chunks: Buffer[] = [];
		for await (const chunk of request) chunks.push(chunk as Buffer);
		const sent = Buffer.concat(chunks);
		const send = (status: number, body: string | Buffer = '', headers = {}) => {
			if (problem === 'lost') return request.socket.destroy();
			response.writeHead(status, headers).end(method === 'HEAD' ? '' : body);
		};
		const refuse = (status: number, code: string) => {
			// S3 really names the key here.
			const id = /Credential=([^/]+)/.exec(authorization)?.[1];
			send(status, `<Error><Code>${code}</Code><AWSAccessKeyId>${id}</AWSAccessKeyId></Error>`);
		};
		if (problem === 'denied') return refuse(403, 'SignatureDoesNotMatch');
		if (problem === 'busy') return refuse(503, 'SlowDown');
		if (request.headers['x-amz-content-sha256'] !== hash('sha256', sent)) {
			return refuse(400, 'XAmzContentSHA256Mismatch');
		}
		if (method === 'PUT') {
			const source = request.headers['x-amz-copy-source'];
			if (source === undefined) files.set(key, sent);
			else {
				const from = files.get(decodeURIComponent(String(source)).slice(bucket.length + 2));
				if (!from) return refuse(404, 'NoSuchKey');
				files.set(key, from);
			}
			return send(200, source === undefined ? '' : '<CopyObjectResult></CopyObjectResult>');
		}
		if (method === 'DELETE') {
			files.delete(key);
			return send(204);
		}
		if (key) {
			const body = files.get(key);
			return body ? send(200, body) : refuse(404, 'NoSuchKey');
		}
		const { searchParams } = url;
		const prefix = searchParams.get('prefix') ?? '';
		const rows = new Map<string, string>();
		for (const [name, body] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) {
			if (!name.startsWith(prefix)) continue;
			const cut = searchParams.get('delimiter') ? name.indexOf('/', prefix.length) : -1;
			if (cut >= 0) {
				const folder = escape(name.slice(0, cut + 1));
				rows.set(folder, `<CommonPrefixes><Prefix>${folder}</Prefix></CommonPrefixes>`);
			} else {
				const stamp = `&quot;${hash('md5', body)}&quot;`;
				rows.set(name, `<Contents><Key>${escape(name)}</Key><ETag>${stamp}</ETag></Contents>`);
			}
		}
		const start = Number(searchParams.get('continuation-token')?.split('&')[1] ?? 0);
		const more = start + page < rows.size;
		send(
			200,
			`<ListBucketResult><IsTruncated>${more}</IsTruncated>${
				more ? `<NextContinuationToken>a&amp;${start + page}</NextContinuationToken>` : ''
			}${[...rows.values()].slice(start, start + page).join('')}</ListBucketResult>`,
		);
	}
	const server = createServer((request, response) => {
		answer(request, response).catch(() => request.socket.destroy());
	});
	await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
	return {
		endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
		files,
		requests,
		failWhen(rule: typeof fail) {
			fail = rule;
		},
		works() {
			fail = () => undefined;
		},
		stop: () => {
			server.closeAllConnections();
			server.close();
		},
	};
}
export type FakeS3 = Awaited<ReturnType<typeof startFakeS3>>;
