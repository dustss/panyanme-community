from app.services.gym_popularity import gym_heat_score


def test_gym_heat_score_weights():
    assert gym_heat_score(follower_count=10, check_in_count=5, active_route_count=2) == 10 * 2 + 5 + 2 * 3
    assert gym_heat_score(follower_count=0, check_in_count=0, active_route_count=0) == 0


def test_gym_heat_score_ordering_example():
    quiet = gym_heat_score(follower_count=1, check_in_count=2, active_route_count=1)
    active = gym_heat_score(follower_count=20, check_in_count=50, active_route_count=15)
    assert active > quiet
