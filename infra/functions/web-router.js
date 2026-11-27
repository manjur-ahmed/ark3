// CloudFront viewer-request function for the website (cloudfront-js-2.0).
//   www.ark3.io/...  -> 301 to ark3.io/...
//   /path/           -> 301 to /path (one address per page)
//   /docs, /app/...  -> /index.html (single-page app routes)
// Files with an extension (/assets/x.js, /favicon.svg) pass through.

function handler(event) {
  var request = event.request
  var uri = request.uri
  var host = request.headers.host ? request.headers.host.value : ''

  if (host.indexOf('www.') === 0) {
    return { statusCode: 301, statusDescription: 'Moved Permanently', headers: { location: { value: 'https://' + host.slice(4) + uri } } }
  }
  if (uri.length > 1 && uri.charAt(uri.length - 1) === '/') {
    return { statusCode: 301, statusDescription: 'Moved Permanently', headers: { location: { value: uri.replace(/\/+$/, '') } } }
  }
  if (uri.lastIndexOf('.') <= uri.lastIndexOf('/')) {
    request.uri = '/index.html'
  }
  return request
}
