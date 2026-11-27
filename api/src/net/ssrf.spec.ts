import { assertPublicHost, checkUrlShape, isPublicAddress, UnsafeUrlError } from './ssrf';

describe('SSRF guard', () => {
  it.each([
    'http://api.example.com',
    'https://localhost',
    'https://127.0.0.1',
    'https://[::1]',
    'https://169.254.169.254',
    'https://metadata.google.internal',
    'https://printer.local',
    'https://user:pass@api.example.com',
    'https://api.example.com:8443',
    'https://intranet',
    'file:///etc/passwd',
    'https://api.example.com/?x=1',
  ])('rejects %s', (url) => {
    expect(() => checkUrlShape(url, { allowMock: false })).toThrow(UnsafeUrlError);
  });

  it('accepts a normal https host', () => {
    expect(checkUrlShape('https://api.example.com', { allowMock: false })).toBe('https://api.example.com');
  });

  it('allows the mock origin only when explicitly permitted', () => {
    expect(checkUrlShape('http://localhost:4010', { allowMock: true, mockOrigin: 'http://localhost:4010' })).toBe('http://localhost:4010');
    expect(() => checkUrlShape('http://localhost:4010', { allowMock: false, mockOrigin: 'http://localhost:4010' })).toThrow();
    expect(() => checkUrlShape('http://localhost:4011', { allowMock: true, mockOrigin: 'http://localhost:4010' })).toThrow();
  });

  it.each([
    '10.0.0.1',
    '172.16.5.4',
    '192.168.1.1',
    '127.0.0.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    'fe80::1',
    'fc00::1',
    '::ffff:10.0.0.1',
  ])('%s is not public', (ip) => expect(isPublicAddress(ip)).toBe(false));
  it.each(['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111'])('%s is public', (ip) => expect(isPublicAddress(ip)).toBe(true));

  it('rejects hosts whose DNS answers include a private address (rebinding-style)', async () => {
    const resolver: any = () => Promise.resolve([{ address: '93.184.216.34' }, { address: '10.0.0.5' }]);
    await expect(assertPublicHost('mixed.example.com', resolver)).rejects.toThrow(UnsafeUrlError);
  });
});
