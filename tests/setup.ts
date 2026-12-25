// Our shadow roots are closed to the page; the tests look inside them through `host.shadowRoot`.
if (typeof Element !== 'undefined') {
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (init) {
    return attach.call(this, { ...init, mode: 'open' });
  };
}
