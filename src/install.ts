import {get} from 'node:https';
import {type IncomingMessage} from 'node:http';
import {createGunzip} from 'node:zlib';
import {pipeline} from 'node:stream/promises';
import {extract} from 'tar';
import {existsSync, mkdirSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {deprecation} from './deprecation';
import {downloadUrl, jarFilename, defaultInstallPath} from './constants';

export type InstallOptions = {
	/** Folder where DynamoDB Local is installed to. @default ".dynamodb" */
	installPath: string;

	/** @deprecated Callback for when the installation is complete. Use the returned Promise instead. */
	onComplete: () => unknown;
};

export const install = async (arg0?: (() => unknown) | Partial<InstallOptions>, arg1?: string): Promise<void> => {
	if (typeof arg0 === 'function' && typeof arg1 === 'string') {
		deprecation('Pass the installPath argument via the first object argument');
		await install({onComplete: arg0, installPath: arg1});
		return;
	}

	if (typeof arg0 === 'function') {
		await install({onComplete: arg0});
		return;
	}

	if (typeof arg1 === 'string') {
		deprecation('Pass the installPath argument via the first object argument');
		await install({installPath: arg1});
		return;
	}

	const installPath = arg0?.installPath ?? resolve(defaultInstallPath);

	if (!existsSync(join(installPath, jarFilename))) {
		console.log(`Installing DynamoDB Local from ${downloadUrl}...`);
		await downloadTarGz(downloadUrl, installPath);

		console.log('Installation of DynamoDB Local complete.');
	}

	// eslint-disable-next-line @typescript-eslint/no-deprecated
	if (arg0?.onComplete) {
		deprecation('install() now returns a Promise to be awaited, that should be used instead of the onComplete callback.');
		// eslint-disable-next-line @typescript-eslint/no-deprecated
		arg0.onComplete();
	}
};

const download = async (url: string): Promise<IncomingMessage> => new Promise((res, rej) => {
	get(url, (response) => {
		if (response.statusCode !== 200) {
			response.resume();
			rej(new Error(`Got status code ${response.statusCode} when attempting to download from ${url}`));
			return;
		}

		res(response);
	}).on('error', rej);
});

const downloadTarGz = async (url: string, destinationDirectory: string): Promise<void> => {
	let response: IncomingMessage | undefined;
	try {
		mkdirSync(destinationDirectory, {recursive: true});
		response = await download(url);
		// Decompress here rather than letting tar detect gzip itself: as of tar
		// 8.0.5 its built-in gunzip throws an uncaught TypeError (crashing the
		// process) when the input stream errors mid-way, e.g. a dropped
		// connection. pipeline() forwards a response error to gunzip, which
		// extract() then rejects with.
		const gunzip = createGunzip();
		await Promise.all([
			pipeline(response, gunzip),
			extract({cwd: destinationDirectory, input: gunzip}),
		]);
	} catch (err) {
		response?.destroy();
		throw new Error(`Error while downloading from ${url}: ${err instanceof Error ? err.message : String(err)}`, {cause: err});
	}
};
