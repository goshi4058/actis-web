// β版の偽ログインで使うアカウント（本番の UID とは無関係）
export const BETA_ACCOUNTS = [
  { id: "admin", label: "管理者", uid: "ACTIS_beta_admin", displayName: "β管理者", email: "admin@beta.actis.test" },
  { id: "beta", label: "βユーザー", uid: "ACTIS_beta_tester", displayName: "βテスター", email: "beta@beta.actis.test" },
  { id: "user", label: "一般ユーザー", uid: "ACTIS_beta_general_user", displayName: "一般ユーザー", email: "user@beta.actis.test" },
]
