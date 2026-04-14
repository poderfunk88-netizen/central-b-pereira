document.getElementById("app").innerHTML = `
  <div class="login-box">
    <h1>CENTRAL B. PEREIRA</h1>
    <p>Acesso protegido</p>
    <input type="text" id="login" placeholder="Login" />
    <input type="password" id="password" placeholder="Senha" />
    <button id="btnLogin">Entrar</button>
    <p>Suporte: Luccas Desenvolvedor de Sistemas - 95 99166-9204</p>
  </div>
`;

document.getElementById("btnLogin").addEventListener("click", login);

function login() {
  const login = document.getElementById("login").value;
  const password = document.getElementById("password").value;

  fetch("/.netlify/functions/api", {
    method: "POST",
    body: JSON.stringify({
      action: "login",
      login,
      password
    })
  })
    .then(res => res.json())
    .then(data => {
      if (data.success) {
        carregarPainel();
      } else {
        alert("Login inválido");
      }
    })
    .catch(() => {
      alert("Erro no servidor");
    });
}

function carregarPainel() {
  document.getElementById("app").innerHTML = `
    <div style="padding:20px;color:white;">
      <h2>Painel do Sistema</h2>
      <p>Login realizado com sucesso ✅</p>
    </div>
  `;
}
