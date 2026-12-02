  const q = new URLSearchParams(location.search), $ = (id) => document.getElementById(id);
  const gbp = (p) => '£' + (p / 100).toFixed(2);
  const qty = +q.get('qty') || 1, each = +q.get('each') || 0;
  const d = new Date(q.get('when'));
  $('img').src = '../' + q.get('img'); $('t').textContent = q.get('t'); $('v').textContent = q.get('v');
  $('w').textContent = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) + ' · ' + d.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(' ', '');
  $('ln').textContent = `${qty} × ${q.get('tt')}`; $('lp').textContent = gbp(each * qty); $('tot').textContent = gbp(each * qty);
  $('paylbl').textContent = 'Pay ' + gbp(each * qty); $('ref').textContent = q.get('ref');
  // Type the card number in, as if filled by the phone's autofill.
  const num = '4242 4242 4242 4242'; let k = 0;
  const typing = setInterval(() => { $('numv').innerHTML = num.slice(0, ++k) + '<i class="caret"></i>'; if (k >= num.length) { clearInterval(typing); $('numv').textContent = num; $('num').classList.remove('on'); } }, 28);
  $('pay').onclick = () => {
    $('pay').classList.add('busy'); $('paylbl').textContent = 'Paying';
    setTimeout(() => {
      $('form').style.display = 'none'; $('done').style.display = 'flex';
      try { const b = JSON.parse(localStorage.getItem('ds_demo_bought')); b.at = Date.now(); localStorage.setItem('ds_demo_bought', JSON.stringify(b)); localStorage.setItem('ds_pass_help', 'closed'); } catch (e) {}
      setTimeout(() => { location.href = '../index.html#/wallet?paid=1&order=' + encodeURIComponent(q.get('ref')); }, 600);
    }, 900);
  };
