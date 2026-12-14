'use strict';
// Mỗi tệp test chạy ở một tiến trình. Hệ điều hành nhả cổng khi tiến trình kết thúc,
// kể cả khi test bị huỷ. Không có giao thức hay dữ liệu nào trên cổng này.
const test = require('node:test');
const net = require('node:net');
const { setTimeout: sleep } = require('node:timers/promises');
test.before(async () => {
  const lock = net.createServer(socket => socket.destroy());
  const start = Date.now();
  for (;;) {
    try {
      await new Promise((resolve, reject) => {
        const failed = error => { lock.removeListener('listening', ready); reject(error); };
        const ready = () => { lock.removeListener('error', failed); resolve(); };
        lock.once('error', failed).once('listening', ready);
        lock.listen({host:'127.0.0.1', port:41763, exclusive:true});
      });
      lock.unref();
      return;
    } catch (e) {
      if (e.code !== 'EADDRINUSE' || Date.now() - start > 1200000) throw e;
      await sleep(250);
    }
  }
});
