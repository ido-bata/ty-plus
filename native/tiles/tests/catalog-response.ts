// Short-lived, offline protocol fixture. This file is never part of the plugin.
import { readSync, writeSync } from "node:fs";

function read(length: number): Buffer {
	const data = Buffer.alloc(length);
	let offset = 0;
	while (offset < length) {
		const n = readSync(0, data, offset, length - offset, null);
		if (n === 0) throw new Error("Unexpected end of request");
		offset += n;
	}
	return data;
}

function send(kind: string, fields: object) {
	const bytes = Buffer.from(
		JSON.stringify({
			kind,
			message: {
				...identity,
				protocol_version: request.message.protocol_version,
				...fields,
			},
		}),
	);
	const header = Buffer.alloc(4);
	header.writeUInt32BE(bytes.length);
	writeSync(1, Buffer.concat([header, bytes]));
}

const request = JSON.parse(read(read(4).readUInt32BE()).toString());
const { metadata, context, method, payload } = request.message;
const identity = {
	request_id: metadata.request_id,
	session_id: metadata.session_id,
};
if (
	request.kind !== "request" ||
	context.host_context.session_id !== identity.session_id ||
	method !== "online.catalog.search" ||
	payload.q !== "fade"
) {
	throw new Error("Unexpected request");
}
send("event", { payload: { event: "accepted", data: identity } });
send("response", {
	outcome: {
		status: "success",
		payload: { items: [], total: 0, offset: 0, limit: 20 },
	},
});
if (process.argv[2] === "abnormal") process.exit(1);
