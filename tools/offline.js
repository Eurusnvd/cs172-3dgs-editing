// Included only in the portable ZIP. A file:// page can read sibling scripts
// but cannot fetch local binary files or start a Worker directly from disk.
window.localDemo = {
    scene: location.hash.slice(1),
    binary(encoded) {
        const port = document.currentScript.port;
        port.postMessage(encoded);
        port.close();
    },
    worker(name) {
        const source = [
            'self.localBinary = ', this.readBinary.toString(), ';\n',
            this.workers[name]
        ];
        const url = URL.createObjectURL(new Blob(source, {type:'text/javascript'}));
        const worker = new Worker(url);
        URL.revokeObjectURL(url);
        worker.addEventListener('message', event => {
            if (!event.data.localPath) return;
            event.stopImmediatePropagation();
            const path = (name === 'dorm' ? 'dorm/' : '') + event.data.localPath;
            const port = event.ports[0];
            if (!this.paths.includes(path)) {
                port.postMessage(null);
                return;
            }
            const script = document.createElement('script');
            script.src = path + '.js';
            script.port = port;
            script.onload = () => script.remove();
            script.onerror = () => { port.postMessage(null); script.remove(); };
            document.head.append(script);
        });
        return worker;
    },
    readBinary: function(localPath) {
        return new Promise((resolve, reject) => {
            const channel = new MessageChannel();
            channel.port1.onmessage = ({data}) => {
                channel.port1.close();
                try {
                    if (!data) throw new Error('Missing offline asset ' + localPath);
                    const parts = [];
                    for (let i=0; i<data.length; i+=262144) {
                        const bytes = atob(data.slice(i,i+262144));
                        const part = new Uint8Array(bytes.length);
                        for (let j=0; j<bytes.length; ++j) part[j] = bytes.charCodeAt(j);
                        parts.push(part);
                    }
                    resolve(new Response(new Blob(parts)));
                } catch (e) { reject(e); }
            };
            self.postMessage({localPath}, [channel.port2]);
        });
    }
};
