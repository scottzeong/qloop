export const COOKIE_NAME = "app_session_id";
export const ONE_YEAR_MS = 1000 * 60 * 60 * 24 * 365; // 하위호환용 (OAuth 콜백에서 사용)
export const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30일 (이메일 로그인 세션)
export const AXIOS_TIMEOUT_MS = 30_000;
export const UNAUTHED_ERR_MSG = 'Please login (10001)';
export const NOT_ADMIN_ERR_MSG = 'You do not have required permission (10002)';
/** 신규 가입 허용 여부. 다시 열려면 true로 바꿔 배포한다. 서버와 로그인·첫 화면이 함께 따른다. */
export const SIGNUP_OPEN: boolean = false;
export const SIGNUP_CLOSED_MSG = '지금은 신규 가입을 받지 않습니다.';
/** 일반 사용자·교수자 로그인 허용 여부. false면 관리자만 쓸 수 있고, 이미 로그인된 상태도 풀린다. 계정과 데이터는 그대로 남는다. */
export const MEMBER_LOGIN_OPEN: boolean = false;
export const MEMBER_LOGIN_CLOSED_MSG = '시스템을 정비하고 있어 지금은 로그인할 수 없습니다.';
